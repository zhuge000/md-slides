/**
 * Markdown 编辑器的自动预览扩展：
 * 光标/选区所在行保持源码可编辑，其余行替换成渲染后的预览（含图片、表格、Mermaid、代码高亮与公式）。
 * 使用 StateField 提供装饰，支持多行代码块/表格的块级替换。
 */
import { StateField, type EditorState, type Range, type Text } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';
import { t } from '@/i18n';
import {
  getMermaidFontSize,
  renderMermaidAsSvg,
} from '@/renderer/blocks/MermaidDiagram';
import { renderBlockToHtml } from '@/renderer/blocks/renderBlockHtml';

interface SpecialBlock {
  startLine: number;
  endLine: number;
  source: string;
  /** 代码围栏语言（如 mermaid） */
  lang?: string;
}

interface DocumentAnalysis {
  specialBlocks: SpecialBlock[];
  /** 已由特殊块或 frontmatter 覆盖的行（不再逐行渲染） */
  groupedLines: Set<number>;
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})([^\s`]*)/;
const FRONTMATTER_KEY_RE = /^[A-Za-z0-9_-]+\s*:/;

function analyzeDocument(doc: Text): DocumentAnalysis {
  const specialBlocks: SpecialBlock[] = [];
  const groupedLines = new Set<number>();
  const total = doc.lines;

  // YAML frontmatter 保持源码形态，不做预览替换
  if (total >= 2 && doc.line(1).text.trim() === '---' && FRONTMATTER_KEY_RE.test(doc.line(2).text)) {
    for (let lineNo = 3; lineNo <= total; lineNo += 1) {
      if (doc.line(lineNo).text.trim() === '---') {
        for (let cursor = 1; cursor <= lineNo; cursor += 1) groupedLines.add(cursor);
        break;
      }
    }
    groupedLines.add(1);
  }

  let lineNo = 1;
  while (lineNo <= total) {
    if (groupedLines.has(lineNo)) {
      lineNo += 1;
      continue;
    }
    const text = doc.line(lineNo).text;
    const fence = text.match(FENCE_RE);
    if (fence) {
      const marker = fence[1];
      const char = marker[0];
      const minLength = marker.length;
      let endLine = total;
      for (let cursor = lineNo + 1; cursor <= total; cursor += 1) {
        const trimmed = doc.line(cursor).text.trim();
        const match = trimmed.match(/^(`{3,}|~{3,})$/);
        if (match && match[1][0] === char && match[1].length >= minLength) {
          endLine = cursor;
          break;
        }
      }
      const source = doc.sliceString(doc.line(lineNo).from, doc.line(endLine).to);
      specialBlocks.push({
        startLine: lineNo,
        endLine,
        source,
        lang: fence[2]?.toLowerCase() || undefined,
      });
      for (let cursor = lineNo; cursor <= endLine; cursor += 1) groupedLines.add(cursor);
      lineNo = endLine + 1;
      continue;
    }

    const trimmed = text.trim();
    if (trimmed.startsWith('$$')) {
      const singleLine = trimmed.length > 4 && trimmed.endsWith('$$');
      if (!singleLine) {
        let endLine = total;
        for (let cursor = lineNo + 1; cursor <= total; cursor += 1) {
          if (doc.line(cursor).text.trim().endsWith('$$')) {
            endLine = cursor;
            break;
          }
        }
        const source = doc.sliceString(doc.line(lineNo).from, doc.line(endLine).to);
        specialBlocks.push({ startLine: lineNo, endLine, source });
        for (let cursor = lineNo; cursor <= endLine; cursor += 1) groupedLines.add(cursor);
        lineNo = endLine + 1;
        continue;
      }
    }

    if (trimmed.startsWith('|')) {
      let endLine = lineNo;
      while (endLine + 1 <= total && doc.line(endLine + 1).text.trim().startsWith('|')) {
        endLine += 1;
      }
      if (endLine > lineNo) {
        const source = doc.sliceString(doc.line(lineNo).from, doc.line(endLine).to);
        specialBlocks.push({ startLine: lineNo, endLine, source });
        for (let cursor = lineNo; cursor <= endLine; cursor += 1) groupedLines.add(cursor);
        lineNo = endLine + 1;
        continue;
      }
    }
    lineNo += 1;
  }

  return { specialBlocks, groupedLines };
}

const cacheWithoutResolve = new Map<string, string>();
const cacheByResolve = new WeakMap<(src: string) => string, Map<string, string>>();

function renderHtmlCached(
  source: string,
  resolveImageSrc?: (src: string) => string,
): string {
  let cache = cacheWithoutResolve;
  if (resolveImageSrc) {
    let found = cacheByResolve.get(resolveImageSrc);
    if (!found) {
      found = new Map<string, string>();
      cacheByResolve.set(resolveImageSrc, found);
    }
    cache = found;
  }
  const cached = cache.get(source);
  if (cached !== undefined) return cached;
  let html = '';
  try {
    html = renderBlockToHtml(source, { resolveImageSrc });
  } catch {
    html = '';
  }
  cache.set(source, html);
  return html;
}

class LivePreviewWidget extends WidgetType {
  constructor(
    readonly html: string,
    readonly activatePos: number,
  ) {
    super();
  }

  eq(other: LivePreviewWidget): boolean {
    return other.html === this.html && other.activatePos === this.activatePos;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'md-live-widget';
    wrap.innerHTML = this.html;
    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({
        selection: { anchor: this.activatePos },
        scrollIntoView: true,
      });
      view.focus();
    });
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** 去掉 Mermaid 代码围栏的首尾行，得到流程图源码 */
function extractMermaidCode(source: string): string {
  const lines = source.split('\n');
  if (lines.length >= 2 && FENCE_RE.test(lines[0])) lines.shift();
  const last = lines[lines.length - 1];
  if (lines.length >= 1 && /^ {0,3}(`{3,}|~{3,})\s*$/.test(last)) lines.pop();
  return lines.join('\n');
}

/** Mermaid 代码围栏的自动预览：用与幻灯片预览相同的 SVG 渲染，而不是源码高亮 */
class MermaidLiveWidget extends WidgetType {
  private cancellers = new Set<() => void>();

  constructor(
    readonly code: string,
    readonly fontSize: number,
  ) {
    super();
  }

  eq(other: MermaidLiveWidget): boolean {
    return (
      other instanceof MermaidLiveWidget &&
      other.code === this.code &&
      other.fontSize === this.fontSize
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'md-live-widget';
    const diagram = document.createElement('div');
    diagram.className = 'mermaid-diagram';
    const loading = document.createElement('div');
    loading.className = 'mermaid-loading';
    loading.textContent = t('mermaid.loading');
    diagram.appendChild(loading);
    wrap.appendChild(diagram);

    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({
        selection: { anchor: view.posAtDOM(wrap) },
        scrollIntoView: true,
      });
      view.focus();
    });

    let cancelled = false;
    const cancel = () => {
      cancelled = true;
    };
    this.cancellers.add(cancel);
    void renderMermaidAsSvg(this.code, this.fontSize)
      .then((svg) => {
        if (cancelled) return;
        diagram.innerHTML = svg;
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = document.createElement('pre');
        error.className = 'mermaid-error';
        error.textContent = t('mermaid.failed', {
          error: err instanceof Error ? err.message : String(err),
        });
        diagram.replaceChildren(error);
      })
      .finally(() => this.cancellers.delete(cancel));

    return wrap;
  }

  destroy(): void {
    this.cancellers.forEach((cancel) => cancel());
    this.cancellers.clear();
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildDecorations(
  state: EditorState,
  resolveImageSrc?: (src: string) => string,
  editorFontSize?: number,
): DecorationSet {
  const doc = state.doc;
  const analysis = analyzeDocument(doc);
  const mermaidFontSize = getMermaidFontSize('editor', editorFontSize);

  const activeLines = new Set<number>();
  for (const range of state.selection.ranges) {
    const fromLine = doc.lineAt(range.from).number;
    const toLine = doc.lineAt(range.to).number;
    for (let lineNo = fromLine; lineNo <= toLine; lineNo += 1) activeLines.add(lineNo);
  }

  const decorations: Range<Decoration>[] = [];

  for (const block of analysis.specialBlocks) {
    let activeInside = false;
    for (let lineNo = block.startLine; lineNo <= block.endLine; lineNo += 1) {
      if (activeLines.has(lineNo)) {
        activeInside = true;
        break;
      }
    }
    if (activeInside) continue;
    const from = doc.line(block.startLine).from;
    const to = doc.line(block.endLine).to;
    let widget: WidgetType;
    if (block.lang === 'mermaid') {
      widget = new MermaidLiveWidget(extractMermaidCode(block.source), mermaidFontSize);
    } else {
      const html = renderHtmlCached(block.source, resolveImageSrc);
      if (!html.trim()) continue;
      widget = new LivePreviewWidget(html, from);
    }
    if (block.startLine === block.endLine) {
      decorations.push(Decoration.replace({ widget }).range(from, to));
    } else {
      decorations.push(Decoration.replace({ widget, block: true }).range(from, to));
    }
  }

  for (let lineNo = 1; lineNo <= doc.lines; lineNo += 1) {
    if (analysis.groupedLines.has(lineNo) || activeLines.has(lineNo)) continue;
    const line = doc.line(lineNo);
    if (!line.text.trim()) continue;
    const html = renderHtmlCached(line.text, resolveImageSrc);
    if (!html.trim()) continue;
    const widget = new LivePreviewWidget(html, line.from);
    decorations.push(Decoration.replace({ widget }).range(line.from, line.to));
  }

  return Decoration.set(decorations, true);
}

/** 创建自动预览扩展；resolveImageSrc 用于把图片相对路径转成可加载地址 */
export function createLivePreviewExtension(
  resolveImageSrc?: (src: string) => string,
  editorFontSize?: number,
) {
  return StateField.define<DecorationSet>({
    create(state) {
      return buildDecorations(state, resolveImageSrc, editorFontSize);
    },
    update(decorations, transaction) {
      if (transaction.docChanged || transaction.selection) {
        return buildDecorations(transaction.state, resolveImageSrc, editorFontSize);
      }
      return decorations;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}
