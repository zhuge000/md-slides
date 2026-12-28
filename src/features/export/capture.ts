/**
 * 导出快照：把一页幻灯片渲染到不可见的逻辑画布中，等待异步内容完成后
 * 测量 DOM 坐标并转换为 PPTX 场景模型。坐标系与预览完全一致。
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { ParsedBlock, ParsedSlide } from '@/core/markdown/parseDeck';
import type { SlideElement, SlidePatch, SlideSize } from '@/core/model/types';
import {
  parseCssColor,
  toSceneFill,
  type SceneItem,
  type SceneLineItem,
  type SceneParagraph,
  type SceneRun,
  type SceneShapeItem,
  type SceneStroke,
  type SceneTableItem,
  type SceneTextItem,
  type SlideScene,
} from '@/core/pptx/scene';
import { isExternalUrl } from '@/core/paths';
import { getVideoSources, isVideoBlock } from '@/core/layout/videoBlocks';
import { scaleSceneItems } from '@/core/pptx/sceneScale';
import { SlideCanvas } from '@/renderer/stage/SlideCanvas';
import { measureSlideOverflow } from '@/renderer/stage/slideFit';
import { readProjectAssetDataUrl } from '@/services/project';

export interface CaptureSlideOptions {
  slide: ParsedSlide;
  size: SlideSize;
  patch?: SlidePatch;
  projectDir: string | null;
  resolveImageSrc?: (src: string) => string;
  /** frontmatter 主题 / 字体，与编辑预览保持一致 */
  theme?: string;
  font?: string;
}

interface SceneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CaptureContext {
  slideIndex: number;
  rootRect: DOMRect;
  projectDir: string | null;
  warnings: Set<string>;
}

const MERMAID_WAIT_MS = 6000;
const IMAGE_WAIT_MS = 4000;
const VIDEO_WAIT_MS = 4000;
/** PPTX 内嵌视频的体积上限（base64 字符数，约等于 20 MB 原始文件） */
const VIDEO_EMBED_LIMIT = 28_000_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

function relativeRect(rect: DOMRect, root: DOMRect): SceneRect {
  return {
    x: rect.left - root.left,
    y: rect.top - root.top,
    w: rect.width,
    h: rect.height,
  };
}

function alignOf(value: string): 'left' | 'center' | 'right' {
  if (value === 'center') return 'center';
  if (value === 'right' || value === 'end') return 'right';
  return 'left';
}

function isBoldWeight(weight: string): boolean {
  const numeric = Number(weight);
  if (!Number.isNaN(numeric)) return numeric >= 600;
  return weight === 'bold' || weight === 'bolder';
}

function fontFaceOf(element: Element, fallback = 'Microsoft YaHei'): string {
  const family = getComputedStyle(element).fontFamily ?? '';
  const first = family.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '');
  if (!first) return fallback;
  if (/^(system-ui|-apple-system|sans-serif|serif|monospace|inherit)$/i.test(first)) return fallback;
  return first;
}

function colorHexOf(element: Element, fallback = '1F2937'): string {
  return parseCssColor(getComputedStyle(element).color)?.hex ?? fallback;
}

function lineHeightOf(element: Element, fontSize: number, fallbackMultiple: number): number {
  const raw = getComputedStyle(element).lineHeight;
  const parsed = parseFloat(raw);
  if (raw !== 'normal' && Number.isFinite(parsed) && parsed > 0) return parsed;
  return fontSize * fallbackMultiple;
}

function strokeOf(
  color: string | null | undefined,
  width: number,
  dash: SceneStroke['dash'],
): SceneStroke | undefined {
  const parsed = parseCssColor(color);
  if (!parsed || width <= 0) return undefined;
  const transparency = Math.round((1 - parsed.alpha) * 100);
  return transparency > 0
    ? { color: parsed.hex, width, dash, transparency }
    : { color: parsed.hex, width, dash };
}

/* ==================== 文本抽取 ==================== */

interface InlineContext {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  color?: string;
  fontSize?: number;
}

function collectRuns(node: Node, ctx: InlineContext, runs: SceneRun[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = (node.nodeValue ?? '').replace(/\r\n?/g, '\n');
    if (!raw) return;
    const lines = raw.split('\n');
    lines.forEach((line, index) => {
      if (index > 0) runs.push({ text: '\n' });
      const text = line.replace(/[ \t\u00a0]+/g, ' ');
      if (!text) return;
      runs.push({
        text,
        bold: ctx.bold,
        italic: ctx.italic,
        underline: ctx.underline,
        strike: ctx.strike,
        color: ctx.code ? '1E3A8A' : ctx.color,
        fontSize: ctx.fontSize,
        fontFace: ctx.code ? 'Consolas' : undefined,
      });
    });
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') {
    runs.push({ text: '\n' });
    return;
  }
  if (tag === 'svg' || tag === 'style' || tag === 'script' || tag === 'ul' || tag === 'ol') return;
  if (el.classList.contains('katex-mathml')) return;

  const next: InlineContext = { ...ctx };
  const style = getComputedStyle(el);
  if (tag === 'strong' || tag === 'b' || isBoldWeight(style.fontWeight)) next.bold = true;
  if (tag === 'em' || tag === 'i' || style.fontStyle === 'italic') next.italic = true;
  const decoration = style.textDecorationLine || style.textDecoration || '';
  if (tag === 'u' || decoration.includes('underline')) next.underline = true;
  if (tag === 's' || tag === 'del' || tag === 'strike' || decoration.includes('line-through')) {
    next.strike = true;
  }
  if (tag === 'a') next.underline = true;
  if (tag === 'code' && !el.closest('pre')) next.code = true;

  const computedColor = parseCssColor(style.color);
  if (computedColor) next.color = computedColor.hex;
  const computedFontSize = parseFloat(style.fontSize);
  if (computedFontSize > 0) next.fontSize = computedFontSize;

  el.childNodes.forEach((child) => collectRuns(child, next, runs));
}

function trimRuns(runs: SceneRun[]): SceneRun[] {
  const copy = runs.map((run) => ({ ...run })).filter((run) => run.text.length > 0);
  while (copy.length > 0 && !copy[0].text.trim()) copy.shift();
  while (copy.length > 0 && !copy[copy.length - 1].text.trim()) copy.pop();
  if (copy.length === 0) return [];
  copy[0].text = copy[0].text.replace(/^\s+/, '');
  copy[copy.length - 1].text = copy[copy.length - 1].text.replace(/\s+$/, '');
  return copy.filter((run) => run.text.length > 0);
}

function buildParagraphs(
  runs: SceneRun[],
  base: {
    fontSize: number;
    color: string;
    fontFace: string;
    align: 'left' | 'center' | 'right';
    bold?: boolean;
  },
  extra: Partial<SceneParagraph> = {},
): SceneParagraph[] {
  const paragraphs: SceneParagraph[] = [];
  let current: SceneRun[] = [];
  const flush = () => {
    const cleaned = trimRuns(current);
    if (cleaned.length > 0) {
      paragraphs.push({
        runs: cleaned,
        fontSize: base.fontSize,
        color: base.color,
        fontFace: base.fontFace,
        align: base.align,
        bold: base.bold,
        ...extra,
      });
    }
    current = [];
  };
  for (const run of runs) {
    if (run.text === '\n') {
      flush();
      continue;
    }
    current.push(run);
  }
  flush();
  return paragraphs;
}

function paragraphsFromElement(root: Element): SceneParagraph[] {
  const childParagraphs = Array.from(root.querySelectorAll(':scope > p'));
  const targets: Element[] = childParagraphs.length > 0 ? childParagraphs : [root];
  const paragraphs: SceneParagraph[] = [];
  for (const target of targets) {
    const style = getComputedStyle(target);
    const runs: SceneRun[] = [];
    target.childNodes.forEach((child) => collectRuns(child, {}, runs));
    paragraphs.push(
      ...buildParagraphs(runs, {
        fontSize: parseFloat(style.fontSize) || 30,
        color: colorHexOf(target),
        fontFace: fontFaceOf(target),
        align: alignOf(style.textAlign),
        bold: isBoldWeight(style.fontWeight),
      }),
    );
  }
  return paragraphs;
}

/* ==================== 各块类型抽取 ==================== */

function textItemBase(rect: SceneRect): Pick<SceneTextItem, 'kind' | 'x' | 'y' | 'w' | 'h'> {
  return { kind: 'text', x: rect.x, y: rect.y, w: rect.w, h: rect.h };
}

function extractHeading(blockEl: HTMLElement, rect: SceneRect): SceneTextItem | null {
  const el = blockEl.querySelector('h1,h2,h3,h4,h5,h6') ?? blockEl;
  const style = getComputedStyle(el);
  const fontSize = parseFloat(style.fontSize) || 30;
  const color = colorHexOf(el, '111827');
  const fontFace = fontFaceOf(el);
  const runs: SceneRun[] = [];
  el.childNodes.forEach((child) => collectRuns(child, {}, runs));
  const paragraphs = buildParagraphs(runs, {
    fontSize,
    color,
    fontFace,
    align: alignOf(style.textAlign),
    bold: true,
  });
  if (paragraphs.length === 0) return null;
  return {
    ...textItemBase(rect),
    paragraphs,
    fontSize,
    color,
    fontFace,
    align: alignOf(style.textAlign),
    margin: 0,
    valign: 'top',
    lineSpacingMultiple: 1.0,
    lineHeight: lineHeightOf(el, fontSize, 1.25),
  };
}

function extractFlowText(blockEl: HTMLElement, rect: SceneRect): SceneTextItem | null {
  const style = getComputedStyle(blockEl);
  const paragraphs = paragraphsFromElement(blockEl);
  if (paragraphs.length === 0) return null;
  const fontSize = parseFloat(style.fontSize) || 30;
  const color = colorHexOf(blockEl);
  return {
    ...textItemBase(rect),
    paragraphs,
    fontSize,
    color,
    fontFace: fontFaceOf(blockEl),
    align: alignOf(style.textAlign),
    margin: 0,
    valign: 'top',
    lineSpacingMultiple: 1.2,
    lineHeight: lineHeightOf(blockEl, fontSize, 1.55),
  };
}

function extractBlockquote(blockEl: HTMLElement, rect: SceneRect): SceneTextItem | null {
  const quote = blockEl.querySelector('blockquote') ?? blockEl;
  const style = getComputedStyle(quote);
  const paragraphs = paragraphsFromElement(quote);
  if (paragraphs.length === 0) return null;
  const fontSize = parseFloat(style.fontSize) || 30;
  const color = colorHexOf(quote, '475569');
  return {
    ...textItemBase(rect),
    paragraphs,
    fontSize,
    color,
    fontFace: fontFaceOf(quote),
    align: alignOf(style.textAlign),
    fill: toSceneFill(style.backgroundColor) ?? { color: 'F8FAFC' },
    margin: parseFloat(style.paddingTop) || 10,
    valign: 'top',
    lineSpacingMultiple: 1.2,
    lineHeight: lineHeightOf(quote, fontSize, 1.55),
  };
}

function extractList(blockEl: HTMLElement, rect: SceneRect): SceneTextItem | null {
  const list = blockEl.querySelector('ul,ol');
  if (!list) return null;
  const style = getComputedStyle(list);
  const fontSize = parseFloat(style.fontSize) || 30;
  const color = colorHexOf(list);
  const fontFace = fontFaceOf(list);
  const paragraphs: SceneParagraph[] = [];

  const walkList = (listEl: Element, level: number) => {
    const ordered = listEl.tagName.toLowerCase() === 'ol';
    Array.from(listEl.children).forEach((li) => {
      if (li.tagName.toLowerCase() !== 'li') return;
      const runs: SceneRun[] = [];
      li.childNodes.forEach((child) => {
        if (child.nodeType === Node.ELEMENT_NODE) {
          const tag = (child as Element).tagName;
          if (tag === 'UL' || tag === 'OL') return;
        }
        collectRuns(child, {}, runs);
      });
      paragraphs.push(
        ...buildParagraphs(
          runs,
          { fontSize, color, fontFace: fontFaceOf(li), align: 'left' },
          { bullet: ordered ? 'number' : 'bullet', level },
        ),
      );
      Array.from(li.children).forEach((child) => {
        if (child.tagName === 'UL' || child.tagName === 'OL') walkList(child, level + 1);
      });
    });
  };
  walkList(list, 0);

  if (paragraphs.length === 0) return null;
  return {
    ...textItemBase(rect),
    paragraphs,
    fontSize,
    color,
    fontFace,
    align: 'left',
    margin: 0,
    valign: 'top',
    lineSpacingMultiple: 1.2,
    lineHeight: lineHeightOf(list, fontSize, 1.55),
  };
}

function extractCode(blockEl: HTMLElement, rect: SceneRect): SceneTextItem | null {
  const pre = blockEl.querySelector('pre');
  if (!pre) return null;
  const code = pre.querySelector('code') ?? pre;
  const style = getComputedStyle(pre);
  const text = (code.textContent ?? pre.textContent ?? '').replace(/\n$/, '');
  if (!text) return null;
  const fontSize = parseFloat(style.fontSize) || 22;
  const fill = toSceneFill(style.backgroundColor) ?? { color: 'F6F8FA' };
  const borderColor = parseCssColor(style.borderTopColor)?.hex ?? 'E5E7EB';
  const paragraphs: SceneParagraph[] = text.split('\n').map((line) => ({
    runs: [{ text: line }],
    fontSize,
    color: '1F2937',
    fontFace: 'Consolas',
    align: 'left',
  }));
  return {
    ...textItemBase(rect),
    paragraphs,
    fontSize,
    color: '1F2937',
    fontFace: 'Consolas',
    align: 'left',
    fill,
    line: { color: borderColor, width: 1, dash: 'solid' },
    margin: parseFloat(style.paddingTop) || 16,
    valign: 'top',
    lineSpacingMultiple: 1.1,
    lineHeight: lineHeightOf(pre, fontSize, 1.5),
  };
}

function extractMath(blockEl: HTMLElement, rect: SceneRect): SceneTextItem | null {
  const annotation = blockEl.querySelector('annotation')?.textContent?.trim();
  const raw = (annotation ?? blockEl.textContent ?? '').trim();
  if (!raw) return null;
  const display = blockEl.querySelector('.katex-display, .katex') ?? blockEl;
  const fontSize = parseFloat(getComputedStyle(display).fontSize) || 30;
  return {
    ...textItemBase(rect),
    paragraphs: [
      {
        runs: [{ text: raw }],
        fontSize,
        color: '1F2937',
        fontFace: 'Cambria Math',
        align: 'center',
      },
    ],
    fontSize,
    color: '1F2937',
    fontFace: 'Cambria Math',
    align: 'center',
    margin: 0,
    valign: 'middle',
    lineHeight: lineHeightOf(display, fontSize, 1.3),
  };
}

function extractTable(blockEl: HTMLElement, rect: SceneRect): SceneTableItem | null {
  const table = blockEl.querySelector('table');
  if (!table) return null;
  const trs = Array.from(table.querySelectorAll('tr'));
  if (trs.length === 0) return null;

  const rows = trs.map((tr) =>
    Array.from(tr.children)
      .filter((cell) => cell.tagName === 'TH' || cell.tagName === 'TD')
      .map((cell) => {
        const style = getComputedStyle(cell);
        const fill = toSceneFill(style.backgroundColor);
        return {
          text: (cell.textContent ?? '').replace(/\s+/g, ' ').trim(),
          bold: cell.tagName === 'TH' || isBoldWeight(style.fontWeight) || undefined,
          align: alignOf(style.textAlign),
          fill,
          color: parseCssColor(style.color)?.hex,
          fontSize: parseFloat(style.fontSize) || undefined,
        };
      }),
  );

  const firstRowCells = Array.from(trs[0].children).filter(
    (cell) => cell.tagName === 'TH' || cell.tagName === 'TD',
  );
  const colW = firstRowCells.map((cell) => cell.getBoundingClientRect().width);
  const rowH = trs.map((tr) => tr.getBoundingClientRect().height);
  const sample = firstRowCells[0] ?? table;
  const sampleStyle = getComputedStyle(sample);

  return {
    kind: 'table',
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    rows,
    colW: colW.every((w) => w > 0) ? colW : undefined,
    rowH: rowH.every((h) => h > 0) ? rowH : undefined,
    fontSize: parseFloat(sampleStyle.fontSize) || 24,
    color: parseCssColor(sampleStyle.color)?.hex ?? '1F2937',
    borderColor: parseCssColor(sampleStyle.borderTopColor)?.hex ?? 'D1D5DB',
    fontFace: fontFaceOf(sample),
  };
}

function extractThematicBreak(rect: SceneRect): SceneLineItem | null {
  if (rect.w <= 0) return null;
  const y = rect.y + Math.max(rect.h / 2, 0);
  return {
    kind: 'line',
    from: [rect.x, y],
    to: [rect.x + rect.w, y],
    stroke: { color: 'E5E7EB', width: 2, dash: 'solid' },
  };
}

/* ==================== 图片与 Mermaid ==================== */

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

function imageRelativeUrl(block: ParsedBlock): string | null {
  const node = block.node as unknown as {
    children?: Array<{ type?: string; url?: string }>;
  };
  const imageNode = node.children?.find((child) => child.type === 'image');
  return typeof imageNode?.url === 'string' ? imageNode.url : null;
}

async function loadProjectImage(relative: string, projectDir: string | null): Promise<string | null> {
  if (!projectDir || isExternalUrl(relative)) return null;
  try {
    return await readProjectAssetDataUrl(projectDir, relative);
  } catch {
    return null;
  }
}

async function fetchImageAsDataUrl(src: string): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:')) return src;
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

async function cropImageDataUrl(
  dataUrl: string,
  crop: { x: number; y: number; w: number; h: number },
): Promise<string> {
  const isFull = crop.x <= 0.0001 && crop.y <= 0.0001 && crop.w >= 0.9999 && crop.h >= 0.9999;
  if (isFull) return dataUrl;
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片加载失败'));
      img.src = dataUrl;
    });
    const naturalW = image.naturalWidth || image.width;
    const naturalH = image.naturalHeight || image.height;
    if (naturalW <= 0 || naturalH <= 0) return dataUrl;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(naturalW * crop.w));
    canvas.height = Math.max(1, Math.round(naturalH * crop.h));
    const context = canvas.getContext('2d');
    if (!context) return dataUrl;
    context.drawImage(
      image,
      Math.round(naturalW * crop.x),
      Math.round(naturalH * crop.y),
      Math.round(naturalW * crop.w),
      Math.round(naturalH * crop.h),
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return canvas.toDataURL('image/png');
  } catch {
    return dataUrl;
  }
}

async function extractImageBlock(
  block: ParsedBlock,
  blockEl: HTMLElement,
  rect: SceneRect,
  ctx: CaptureContext,
): Promise<SceneItem | null> {
  const img = blockEl.querySelector('img');
  if (!img) return null;
  const imgRect = relativeRect(img.getBoundingClientRect(), ctx.rootRect);
  const target = imgRect.w > 0 && imgRect.h > 0 ? imgRect : rect;
  const relative = imageRelativeUrl(block);
  let data: string | null = null;
  if (relative) data = await loadProjectImage(relative, ctx.projectDir);
  if (!data) data = await fetchImageAsDataUrl(img.currentSrc || img.src);
  if (!data) {
    ctx.warnings.add(
      `第 ${ctx.slideIndex + 1} 页图片读取失败，已跳过：${relative ?? img.getAttribute('src') ?? '未知路径'}`,
    );
    return null;
  }
  return {
    kind: 'image',
    x: target.x,
    y: target.y,
    w: target.w,
    h: target.h,
    data,
    alt: img.alt || undefined,
  };
}

/** 视频首帧封面：优先取当前帧，失败时画一个带播放标记的深色占位图 */
function videoPosterDataUrl(video: HTMLVideoElement, w: number, h: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==';
  ctx.fillStyle = '#101827';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (video.readyState >= 2) {
    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    } catch {
      // 跨域或未解码：保留占位底色
    }
  }
  if (video.readyState < 2) {
    const r = Math.min(canvas.width, canvas.height) * 0.12;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.6, cy - r);
    ctx.lineTo(cx - r * 0.6, cy + r);
    ctx.lineTo(cx + r, cy);
    ctx.closePath();
    ctx.fill();
  }
  return canvas.toDataURL('image/png');
}

/**
 * 视频块导出：PPTX 内嵌可播放 mp4，其余格式用首帧封面。
 * 源路径从 Markdown 块提取（DOM 上的 src 已被重写为 asset:// 地址）。
 */
async function extractVideoBlock(
  block: ParsedBlock,
  blockEl: HTMLElement,
  rect: SceneRect,
  ctx: CaptureContext,
): Promise<SceneItem | null> {
  const video = blockEl.querySelector<HTMLVideoElement>('video');
  if (!video) return null;
  const videoRect = relativeRect(video.getBoundingClientRect(), ctx.rootRect);
  const target = videoRect.w > 0 && videoRect.h > 0 ? videoRect : rect;
  const cover = videoPosterDataUrl(video, target.w, target.h);
  const source = getVideoSources(block)[0] ?? '';
  let data = source && !isExternalUrl(source) ? await loadProjectImage(source, ctx.projectDir) : null;
  const reason = !source
    ? '未找到视频源路径'
    : !data
      ? '视频文件读取失败'
      : data.length > VIDEO_EMBED_LIMIT
        ? '视频超过 20 MB 内嵌上限'
        : '';
  if (reason) {
    ctx.warnings.add(`第 ${ctx.slideIndex + 1} 页视频仅导出封面（${reason}）：${source || '未知路径'}`);
    return { kind: 'image', x: target.x, y: target.y, w: target.w, h: target.h, data: cover, alt: 'video' };
  }
  return {
    kind: 'video',
    x: target.x,
    y: target.y,
    w: target.w,
    h: target.h,
    data: data!,
    cover,
    alt: 'video',
  };
}

async function svgToPngDataUrl(
  svg: SVGSVGElement,
  width: number,
  height: number,
): Promise<string | null> {
  try {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    clone.setAttribute('width', String(w));
    clone.setAttribute('height', String(h));
    const hasViewBox = clone.getAttribute('viewBox');
    if (!hasViewBox) {
      const vb = svg.viewBox?.baseVal;
      clone.setAttribute(
        'viewBox',
        vb && vb.width > 0 && vb.height > 0 ? `${vb.x} ${vb.y} ${vb.width} ${vb.height}` : `0 0 ${w} ${h}`,
      );
    }
    clone.style.removeProperty('max-width');
    const xml = new XMLSerializer().serializeToString(clone);
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('SVG 加载失败'));
      image.src = svgUrl;
    });
    const scale = Math.min(2, 2400 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

async function extractMermaidBlock(
  blockEl: HTMLElement,
  rect: SceneRect,
  ctx: CaptureContext,
): Promise<SceneItem | null> {
  const svg = blockEl.querySelector<SVGSVGElement>('.mermaid-diagram svg');
  if (!svg) {
    const errorText = blockEl.querySelector('.mermaid-error')?.textContent ?? '';
    ctx.warnings.add(
      `第 ${ctx.slideIndex + 1} 页 Mermaid 流程图未能渲染，已跳过${errorText ? `：${errorText}` : ''}`,
    );
    return null;
  }
  const svgRect = relativeRect(svg.getBoundingClientRect(), ctx.rootRect);
  const target = svgRect.w > 0 && svgRect.h > 0 ? svgRect : rect;
  const data = await svgToPngDataUrl(svg, target.w, target.h);
  if (!data) {
    ctx.warnings.add(`第 ${ctx.slideIndex + 1} 页 Mermaid 流程图转图片失败，已跳过`);
    return null;
  }
  return { kind: 'image', x: target.x, y: target.y, w: target.w, h: target.h, data };
}

/* ==================== layout 自由元素 ==================== */

async function mapElements(
  elements: SlideElement[],
  ctx: CaptureContext,
): Promise<SceneItem[]> {
  const sorted = [...elements].sort((a, b) => a.z - b.z);
  const items: SceneItem[] = [];

  for (const element of sorted) {
    switch (element.type) {
      case 'shape': {
        const item: SceneShapeItem = {
          anim: element.anim,
          animTarget: `element:${element.id}`,
          kind: 'shape',
          shape: element.shape,
          x: element.x,
          y: element.y,
          w: element.w,
          h: element.h,
          fill: element.fill === 'none' ? undefined : toSceneFill(element.fill),
          stroke: element.stroke
            ? strokeOf(element.stroke.color, element.stroke.width, element.stroke.dash)
            : undefined,
          radius: element.radius,
          rotation: element.rotation,
        };
        items.push(item);
        break;
      }
      case 'arrow': {
        items.push({
          anim: element.anim,
          animTarget: `element:${element.id}`,
          kind: 'line',
          from: element.from,
          to: element.to,
          stroke:
            strokeOf(element.stroke.color, element.stroke.width, element.stroke.dash) ?? {
              color: 'E8463A',
              width: element.stroke.width,
              dash: element.stroke.dash,
            },
          head: element.head !== 'none',
          tail: Boolean(element.tail && element.tail !== 'none'),
        });
        break;
      }
      case 'divider': {
        items.push({
          anim: element.anim,
          animTarget: `element:${element.id}`,
          kind: 'line',
          from: element.from,
          to: element.to,
          stroke:
            strokeOf(element.stroke.color, element.stroke.width, element.stroke.dash) ?? {
              color: '64748B',
              width: element.stroke.width,
              dash: element.stroke.dash,
            },
        });
        break;
      }
      case 'text': {
        const style = element.style ?? {};
        const fontSize = style.fontSize ?? 30;
        const color = parseCssColor(style.color)?.hex ?? '1F2937';
        items.push({
          ...textItemBase({ x: element.x, y: element.y, w: element.w, h: element.h }),
          anim: element.anim,
          animTarget: `element:${element.id}`,
          paragraphs: [
            {
              runs: [{ text: element.text }],
              fontSize,
              color,
              align: style.align ?? 'left',
            },
          ],
          fontSize,
          color,
          align: style.align ?? 'left',
          margin: 0,
          valign: 'top',
          lineSpacingMultiple: 1.2,
          lineHeight: fontSize * 1.5,
          rotation: element.rotation,
        });
        break;
      }
      case 'image': {
        let data = await loadProjectImage(element.src, ctx.projectDir);
        if (!data) data = await fetchImageAsDataUrl(element.src);
        if (!data) {
          ctx.warnings.add(
            `第 ${ctx.slideIndex + 1} 页独立图片读取失败，已跳过：${element.src}`,
          );
        } else {
          if (element.crop) data = await cropImageDataUrl(data, element.crop);
          items.push({
            anim: element.anim,
            animTarget: `element:${element.id}`,
            kind: 'image',
            x: element.x,
            y: element.y,
            w: element.w,
            h: element.h,
            data,
            rotation: element.rotation,
          });
        }
        break;
      }
      case 'table': {
        const rows = element.rows.map((row) =>
          row.map((cell) => {
            const style = element.style ?? {};
            return {
              text: cell.text,
              color: parseCssColor(style.color)?.hex,
              fontSize: style.fontSize,
            };
          }),
        );
        const columnCount = Math.max(1, ...rows.map((row) => row.length));
        const rowCount = Math.max(1, rows.length);
        items.push({
          anim: element.anim,
          animTarget: `element:${element.id}`,
          kind: 'table',
          x: element.x,
          y: element.y,
          w: element.w,
          h: element.h,
          rows,
          colW: Array.from({ length: columnCount }, () => element.w / columnCount),
          rowH: Array.from({ length: rowCount }, () => element.h / rowCount),
          fontSize: element.style?.fontSize ?? 22,
          color: parseCssColor(element.style?.color)?.hex ?? '1F2937',
          borderColor: parseCssColor(element.style?.borderColor)?.hex ?? 'D1D5DB',
        });
        break;
      }
      default:
        break;
    }
  }
  return items;
}

/* ==================== 等待渲染完成 ==================== */

async function waitForCanvas(container: HTMLElement): Promise<void> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (container.querySelector('.stage-canvas .slide-content')) return;
    await sleep(30);
  }
  throw new Error('导出快照渲染超时');
}

async function waitForMermaid(container: HTMLElement): Promise<void> {
  const blocks = Array.from(container.querySelectorAll('.block-mermaid'));
  if (blocks.length === 0) return;
  const deadline = Date.now() + MERMAID_WAIT_MS;
  while (Date.now() < deadline) {
    const done = blocks.every(
      (block) => block.querySelector('svg') || block.querySelector('.mermaid-error'),
    );
    if (done) return;
    await sleep(80);
  }
}

async function waitForImages(container: HTMLElement): Promise<void> {
  const images = Array.from(container.querySelectorAll('img'));
  if (images.length === 0) return;
  await Promise.all(
    images.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, IMAGE_WAIT_MS);
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        img.addEventListener('load', finish, { once: true });
        img.addEventListener('error', finish, { once: true });
      });
    }),
  );
}

async function waitForVideos(container: HTMLElement): Promise<void> {
  const videos = Array.from(container.querySelectorAll('video'));
  if (videos.length === 0) return;
  await Promise.all(
    videos.map((video) => {
      if (video.readyState >= 2) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, VIDEO_WAIT_MS);
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        video.addEventListener('loadeddata', finish, { once: true });
        video.addEventListener('error', finish, { once: true });
      });
    }),
  );
}

async function extractBlock(
  block: ParsedBlock,
  blockEl: HTMLElement,
  rect: SceneRect,
  ctx: CaptureContext,
): Promise<SceneItem[]> {
  // 视频块在 mdast 里通常是 paragraph（行内 HTML），需先于按块类型的分派处理
  if (isVideoBlock(block)) {
    const item = await extractVideoBlock(block, blockEl, rect, ctx);
    return item ? [item] : [];
  }
  switch (block.type) {
    case 'table': {
      const item = extractTable(blockEl, rect);
      return item ? [item] : [];
    }
    case 'image': {
      const item = await extractImageBlock(block, blockEl, rect, ctx);
      return item ? [item] : [];
    }
    case 'mermaid': {
      const item = await extractMermaidBlock(blockEl, rect, ctx);
      return item ? [item] : [];
    }
    case 'code': {
      const item = extractCode(blockEl, rect);
      return item ? [item] : [];
    }
    case 'blockquote': {
      const item = extractBlockquote(blockEl, rect);
      return item ? [item] : [];
    }
    case 'list': {
      const item = extractList(blockEl, rect);
      return item ? [item] : [];
    }
    case 'math': {
      const item = extractMath(blockEl, rect);
      return item ? [item] : [];
    }
    case 'heading': {
      const item = extractHeading(blockEl, rect);
      return item ? [item] : [];
    }
    case 'thematicBreak': {
      const item = extractThematicBreak(rect);
      return item ? [item] : [];
    }
    default: {
      const item = extractFlowText(blockEl, rect);
      return item ? [item] : [];
    }
  }
}

/** 渲染并测量单页，返回 PPTX 场景模型 */
export async function captureSlideScene(options: CaptureSlideOptions): Promise<SlideScene> {
  const { slide, size, patch, projectDir, resolveImageSrc, theme, font } = options;
  const container = document.createElement('div');
  container.className = 'export-capture-host';
  container.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${size.w}px`,
    `height:${size.h}px`,
    'opacity:0',
    'pointer-events:none',
    'z-index:-1',
    'overflow:hidden',
  ].join(';');
  document.body.appendChild(container);

  const root = createRoot(container);
  try {
    root.render(
      createElement(SlideCanvas, {
        slide,
        size,
        patch,
        resolveImageSrc,
        autoFit: false,
        theme,
        font,
      }),
    );
    await waitForCanvas(container);
    await nextFrame();
    await waitForMermaid(container);
    await waitForImages(container);
    await waitForVideos(container);
    try {
      await document.fonts?.ready;
    } catch {
      // 字体加载失败时继续使用系统回退字体
    }
    await nextFrame();
    await nextFrame();

    const canvasEl = container.querySelector<HTMLElement>('.stage-canvas');
    if (!canvasEl) throw new Error('导出快照渲染失败');
    const contentEl = container.querySelector<HTMLElement>('.slide-content');
    if (!contentEl) throw new Error('导出快照渲染失败');
    const rootRect = canvasEl.getBoundingClientRect();
    const frozen =
      patch?.mode === 'frozen' && Object.keys(patch.boxes ?? {}).length > 0;
    const fit = measureSlideOverflow(contentEl, frozen);
    const warnings = new Set<string>();
    if (fit.clipped) {
      warnings.add(
        `第 ${slide.index + 1} 页内容过多：已自动缩小到 ${fit.percent}% 仍超出页面，建议拆分为多页或精简内容`,
      );
    } else if (fit.overflowing) {
      warnings.add(
        `第 ${slide.index + 1} 页内容较多，已自动缩小到 ${fit.percent}% 以适配页面`,
      );
    }
    const ctx: CaptureContext = {
      slideIndex: slide.index,
      rootRect,
      projectDir,
      warnings,
    };
    const items: SceneItem[] = [];

    const blockEls = Array.from(
      container.querySelectorAll<HTMLElement>('.slide-content [data-block-id]'),
    );
    for (const blockEl of blockEls) {
      if (blockEl.closest('.block-hidden')) continue;
      const blockId = blockEl.dataset.blockId;
      const block = slide.blocks.find((candidate) => candidate.id === blockId);
      if (!block) continue;
      const host = blockEl.closest<HTMLElement>('.frozen-block') ?? blockEl;
      const rect = relativeRect(host.getBoundingClientRect(), rootRect);
      if (rect.w <= 0 || rect.h <= 0) continue;
      const scaledX = rect.x * fit.scale;
      const scaledY = rect.y * fit.scale;
      const scaledW = rect.w * fit.scale;
      const scaledH = rect.h * fit.scale;
      if (
        scaledX + scaledW > size.w + 1 ||
        scaledY + scaledH > size.h + 1 ||
        scaledX < -1 ||
        scaledY < -1
      ) {
        warnings.add(`第 ${slide.index + 1} 页有内容超出页面范围，导出时可能被裁剪`);
      }
      const extracted = await extractBlock(block, blockEl, rect, ctx);
      const blockAnim = patch?.blockAnims?.[block.id] ?? patch?.boxes?.[block.id]?.anim;
      if (blockAnim && extracted.length > 0) {
        extracted[0] = {
          ...extracted[0],
          anim: blockAnim,
          animTarget: `block:${block.id}`,
        };
      }
      items.push(...extracted);
    }

    if (patch?.elements && patch.elements.length > 0) {
      items.push(...(await mapElements(patch.elements, ctx)));
    }

    const backgroundHex = parseCssColor(getComputedStyle(canvasEl).backgroundColor)?.hex;
    return {
      index: slide.index,
      width: size.w,
      height: size.h,
      background: backgroundHex ?? 'FFFFFF',
      items: scaleSceneItems(items, fit.scale),
      warnings: Array.from(warnings),
    };
  } finally {
    root.unmount();
    container.remove();
  }
}
