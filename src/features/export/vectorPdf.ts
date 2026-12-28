/**
 * 保留文字的矢量 PDF 导出：
 * - 文本使用 PDF 标准中文字体 STSong-Light（UniGB-UCS2-H 编码），文字可选中、可搜索；
 * - 形状、线条、表格边框为矢量绘制；
 * - 图片以 JPEG XObject 嵌入；不依赖第三方库。
 */
import type {
  SceneImageItem,
  SceneItem,
  SceneLineItem,
  SceneParagraph,
  SceneRun,
  SceneShapeItem,
  SceneStroke,
  SceneTableCell,
  SceneTableItem,
  SceneTextItem,
  SlideScene,
} from '@/core/pptx/scene';
import { concatBytes, dataUrlToBytes } from './binary';

const PX_TO_PT = 0.75;
const CJK_RE = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;

/**
 * PDF 标准字体 Helvetica 的 ASCII 字宽（单位 1/1000 em，Adobe AFM 标准值）。
 * 英文/数字不能交给未嵌入的 STSong-Light：阅读器会用系统宋体（SimSun）替换它，
 * 而宋体的 ASCII 字形是固定半角 500、与 STSong-Light 的比例字宽（M=793、l=228 …）不一致，
 * 阅读器按 /W 推进而字形按宋体落墨，于是宽字母后出现空隙、窄字母与相邻字母挤在一起（th、ld、fl）。
 * 改为 ASCII 走标准 14 字体 Helvetica（WinAnsiEncoding）：各平台阅读器统一替换为 Arial 等
 * 度量兼容字体，且这里按 Helvetica AFM 精确给出宽度，排版宽度与实际推进完全一致。
 */
const HELVETICA_ASCII_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const ASCII_RE = /^[\x20-\x7e]$/;
const HELVETICA_FONT = '/F2';

/** 单个字符在 PDF 字体中的推进宽度（em） */
function charWidthEm(codePoint: number): number {
  if (codePoint >= 0x20 && codePoint <= 0x7e) {
    return (HELVETICA_ASCII_WIDTHS[codePoint - 0x20] ?? 556) / 1000;
  }
  if (codePoint >= 0xff61 && codePoint <= 0xff9f) return 0.5;
  return 1;
}

function measurePdfText(text: string, fontSize: number): number {
  let em = 0;
  for (const ch of text) em += charWidthEm(ch.codePointAt(0) ?? 0);
  return em * fontSize;
}

const encoder = new TextEncoder();
const ascii = (text: string) => encoder.encode(text);

function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.replace('#', '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((ch) => `${ch}${ch}`)
          .join('')
      : raw;
  const value = parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(value)) return [0, 0, 0];
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbOperators(hex: string, stroke: boolean): string {
  const [r, g, b] = hexToRgb(hex);
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} ${
    stroke ? 'RG' : 'rg'
  }`;
}

function encodeTextHex(text: string): string {
  let hex = '';
  for (let index = 0; index < text.length; index += 1) {
    hex += text.charCodeAt(index).toString(16).padStart(4, '0');
  }
  return `<${hex}>`;
}

/** Helvetica + WinAnsiEncoding 下的单字节十六进制串 */
function encodeAsciiHex(text: string): string {
  let hex = '';
  for (let index = 0; index < text.length; index += 1) {
    hex += (text.charCodeAt(index) & 0xff).toString(16).padStart(2, '0');
  }
  return `<${hex}>`;
}

/** 按字形所需字体切分文本：ASCII 走 Helvetica，其余走 STSong-Light */
function splitFontRuns(text: string): Array<{ font: string; text: string }> {
  const runs: Array<{ font: string; text: string }> = [];
  for (const ch of text) {
    const font = ASCII_RE.test(ch) ? HELVETICA_FONT : '/F1';
    const last = runs[runs.length - 1];
    if (last && last.font === font) last.text += ch;
    else runs.push({ font, text: ch });
  }
  return runs;
}

function num(value: number): string {
  return value.toFixed(2);
}

/* ==================== 文本排版（与光栅导出保持同一套测量逻辑） ==================== */

function runSize(
  run: SceneRun | undefined,
  paragraph: Partial<SceneParagraph> | undefined,
  item: SceneTextItem,
): number {
  return run?.fontSize ?? paragraph?.fontSize ?? item.fontSize;
}

function runIsBold(
  run: SceneRun | undefined,
  paragraph: Partial<SceneParagraph> | undefined,
): boolean {
  return Boolean(run?.bold || (run?.bold === undefined && (paragraph?.bold ?? false)));
}

type RunToken = { text: string; run: SceneRun };

function tokenizeRuns(runs: SceneRun[]): RunToken[] {
  const tokens: RunToken[] = [];
  for (const run of runs) {
    let buffer = '';
    const flush = () => {
      if (buffer) {
        tokens.push({ text: buffer, run });
        buffer = '';
      }
    };
    for (const ch of run.text) {
      if (ch === '\n') {
        flush();
        tokens.push({ text: '\n', run });
      } else if (ch === ' ' || ch === '\t' || ch === '\u00a0') {
        flush();
        tokens.push({ text: ' ', run });
      } else if (CJK_RE.test(ch)) {
        flush();
        tokens.push({ text: ch, run });
      } else {
        buffer += ch;
      }
    }
    flush();
  }
  const merged: RunToken[] = [];
  for (const token of tokens) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.run === token.run &&
      last.text !== ' ' &&
      token.text !== ' ' &&
      last.text !== '\n' &&
      token.text !== '\n'
    ) {
      last.text += token.text;
    } else {
      merged.push(token);
    }
  }
  return merged;
}

interface TextSegment {
  text: string;
  run: SceneRun;
  width: number;
}

interface TextLine {
  segments: TextSegment[];
  width: number;
}

function layoutParagraphLines(
  paragraph: SceneParagraph,
  item: SceneTextItem,
  maxWidth: number,
): TextLine[] {
  const tokens = tokenizeRuns(paragraph.runs);
  const lines: TextLine[] = [];
  let current: TextLine = { segments: [], width: 0 };

  const pushLine = () => {
    while (current.segments.length > 0) {
      const last = current.segments[current.segments.length - 1];
      if (!last.text.trim()) {
        current.width -= last.width;
        current.segments.pop();
      } else break;
    }
    lines.push(current);
    current = { segments: [], width: 0 };
  };

  for (const token of tokens) {
    if (token.text === '\n') {
      pushLine();
      continue;
    }
    const size = runSize(token.run, paragraph, item);
    const text = token.text;
    const width = measurePdfText(text, size);
    const isSpace = !text.trim();
    if (current.width + width <= maxWidth + 0.5 || current.segments.length === 0) {
      if (isSpace && current.segments.length === 0) continue;
      if (width > maxWidth && text.length > 1) {
        for (const ch of text) {
          const charWidth = measurePdfText(ch, size);
          if (current.width + charWidth > maxWidth + 0.5 && current.segments.length > 0) {
            pushLine();
          }
          current.segments.push({ text: ch, run: token.run, width: charWidth });
          current.width += charWidth;
        }
        continue;
      }
      current.segments.push({ text, run: token.run, width });
      current.width += width;
    } else {
      pushLine();
      if (isSpace) continue;
      if (width > maxWidth && text.length > 1) {
        for (const ch of text) {
          const charWidth = measurePdfText(ch, size);
          if (current.width + charWidth > maxWidth + 0.5 && current.segments.length > 0) {
            pushLine();
          }
          current.segments.push({ text: ch, run: token.run, width: charWidth });
          current.width += charWidth;
        }
        continue;
      }
      current.segments.push({ text, run: token.run, width });
      current.width += width;
    }
  }
  pushLine();
  return lines;
}

/* ==================== PDF 内容生成 ==================== */

interface PdfBuildContext {
  pageHeightPt: number;
  scale: number;
}

function xOf(ctx: PdfBuildContext, x: number): number {
  return x * ctx.scale;
}

function yOf(ctx: PdfBuildContext, y: number): number {
  return ctx.pageHeightPt - y * ctx.scale;
}

/** 生成一段文本的绘制指令：按字体切分后分别定位，x 前进量使用同一套 PDF 字体度量 */
function textOps(
  text: string,
  x: number,
  baseline: number,
  size: number,
  color: string,
  bold: boolean,
  ctx: PdfBuildContext,
): string[] {
  const ops: string[] = [];
  let cursor = x;
  for (const part of splitFontRuns(text)) {
    const encoded = part.font === HELVETICA_FONT ? encodeAsciiHex(part.text) : encodeTextHex(part.text);
    const head = `BT ${part.font} ${num(size * ctx.scale)} Tf ${rgbOperators(color, false)}`;
    const position = `${num(xOf(ctx, cursor))} ${num(baseline)} Td`;
    if (bold) {
      ops.push(
        `${head} ${rgbOperators(color, true)} ${num(
          Math.max(0.4, size * ctx.scale * 0.035),
        )} w 2 Tr ${position} ${encoded} Tj 0 Tr ET`,
      );
    } else {
      ops.push(`${head} ${position} ${encoded} Tj ET`);
    }
    cursor += measurePdfText(part.text, size);
  }
  return ops;
}

function drawTextItem(
  item: SceneTextItem,
  ctx: PdfBuildContext,
  out: string[],
): void {
  const s = ctx.scale;
  const rotation = item.rotation;
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  if (rotation) {
    const cxPdf = xOf(ctx, cx);
    const cyPdf = yOf(ctx, cy);
    const rad = (rotation * Math.PI) / 180;
    out.push('q');
    out.push(`1 0 0 1 ${num(cxPdf)} ${num(cyPdf)} cm`);
    out.push(
      `${num(Math.cos(rad))} ${num(Math.sin(rad))} ${num(-Math.sin(rad))} ${num(
        Math.cos(rad),
      )} 0 0 cm`,
    );
    out.push(`1 0 0 1 ${num(-cxPdf)} ${num(-cyPdf)} cm`);
  }

  if (item.fill) {
    const [r, g, b] = hexToRgb(item.fill.color);
    out.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`);
    out.push(
      `${num(xOf(ctx, item.x))} ${num(yOf(ctx, item.y + item.h))} ${num(item.w * s)} ${num(
        item.h * s,
      )} re f`,
    );
  }
  if (item.line) {
    out.push(rgbOperators(item.line.color, true));
    out.push(`${num(item.line.width * s)} w`);
    out.push(
      `${num(xOf(ctx, item.x))} ${num(yOf(ctx, item.y + item.h))} ${num(item.w * s)} ${num(
        item.h * s,
      )} re S`,
    );
  }

  const margin = item.margin ?? 0;
  const innerX = item.x + margin;
  const innerW = Math.max(1, item.w - margin * 2);
  const innerY = item.y + margin;
  const innerH = Math.max(1, item.h - margin * 2);
  const defaultLineHeight =
    item.lineHeight ?? item.fontSize * (item.lineSpacingMultiple ?? 1.55) * 1.1;
  const align = item.align ?? 'left';

  interface PreparedParagraph {
    paragraph: SceneParagraph;
    lines: TextLine[];
    lineHeight: number;
    bullet: string | null;
    indent: number;
    align: 'left' | 'center' | 'right';
  }
  const prepared: PreparedParagraph[] = [];
  let totalHeight = 0;
  const orderedCounters = new Map<number, number>();
  for (const paragraph of item.paragraphs) {
    const level = paragraph.level ?? 0;
    let marker: string | null = null;
    let indent = 0;
    if (paragraph.bullet) {
      indent = 44 + level * 28;
      if (paragraph.bullet === 'number') {
        const next = (orderedCounters.get(level) ?? 0) + 1;
        orderedCounters.set(level, next);
        marker = `${next}.`;
      } else {
        marker = '•';
      }
    } else {
      orderedCounters.clear();
    }
    const lineHeight =
      paragraph.fontSize && paragraph.fontSize !== item.fontSize
        ? defaultLineHeight * (paragraph.fontSize / item.fontSize)
        : defaultLineHeight;
    const contentWidth = Math.max(8, innerW - indent);
    const lines = layoutParagraphLines(paragraph, item, contentWidth);
    prepared.push({
      paragraph,
      lines,
      lineHeight,
      bullet: marker,
      indent,
      align: paragraph.align ?? align,
    });
    totalHeight += Math.max(1, lines.length) * lineHeight;
  }

  let cursorY = innerY;
  if (item.valign === 'middle') cursorY = innerY + Math.max(0, (innerH - totalHeight) / 2);
  else if (item.valign === 'bottom') cursorY = innerY + Math.max(0, innerH - totalHeight);

  for (const entry of prepared) {
    const startX = innerX + entry.indent;
    const contentWidth = Math.max(8, innerW - entry.indent);
    entry.lines.forEach((line, lineIndex) => {
      const lineY = cursorY + lineIndex * entry.lineHeight + entry.lineHeight / 2;
      let x = startX;
      if (entry.align === 'center') x = startX + (contentWidth - line.width) / 2;
      else if (entry.align === 'right') x = startX + (contentWidth - line.width);

      if (entry.bullet && lineIndex === 0) {
        const fontSize = entry.paragraph.fontSize ?? item.fontSize;
        const color = entry.paragraph.color ?? item.color;
        const baseline = yOf(ctx, lineY) - fontSize * s * 0.35;
        out.push(
          ...textOps(entry.bullet, startX - 44, baseline, fontSize, color, false, ctx),
        );
      }
      for (const segment of line.segments) {
        const run = segment.run;
        const size = runSize(run, entry.paragraph, item);
        const color = run.color ?? entry.paragraph.color ?? item.color;
        const bold = runIsBold(run, entry.paragraph);
        const baseline = yOf(ctx, lineY) - size * s * 0.35;
        out.push(...textOps(segment.text, x, baseline, size, color, bold, ctx));
        if (run.underline || run.strike) {
          const [r, g, b] = hexToRgb(color);
          out.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} RG`);
          out.push(`${num(Math.max(0.5, (size / 16) * s))} w`);
          const lineStart = xOf(ctx, x);
          const lineEnd = xOf(ctx, x + segment.width);
          if (run.strike) {
            const yPdf = yOf(ctx, lineY) - size * s * 0.02;
            out.push(`${num(lineStart)} ${num(yPdf)} m ${num(lineEnd)} ${num(yPdf)} l S`);
          }
          if (run.underline) {
            const yPdf = yOf(ctx, lineY + size * 0.46);
            out.push(`${num(lineStart)} ${num(yPdf)} m ${num(lineEnd)} ${num(yPdf)} l S`);
          }
        }
        x += segment.width;
      }
    });
    cursorY += Math.max(1, entry.lines.length) * entry.lineHeight;
  }

  if (rotation) out.push('Q');
}

function drawTableCellText(
  item: SceneTableItem,
  cell: SceneTableCell,
  x: number,
  y: number,
  w: number,
  h: number,
  ctx: PdfBuildContext,
  out: string[],
): void {
  if (!cell.text) return;
  const s = ctx.scale;
  const fontSize = cell.fontSize ?? item.fontSize;
  const color = cell.color ?? item.color;
  const lineHeight = fontSize * 1.45;
  const padX = 16;
  const padY = 10;
  const maxW = Math.max(8, w - padX * 2);
  const paragraph: SceneParagraph = {
    runs: [{ text: cell.text, bold: cell.bold }],
    fontSize,
    color,
    fontFace: item.fontFace,
    align: cell.align ?? 'left',
  };
  const textItem: SceneTextItem = {
    kind: 'text',
    x,
    y,
    w,
    h,
    paragraphs: [paragraph],
    fontSize,
    color,
    fontFace: item.fontFace,
  };
  const lines = layoutParagraphLines(paragraph, textItem, maxW);
  const totalH = lines.length * lineHeight;
  let lineY = y + Math.max(padY, (h - totalH) / 2) + lineHeight / 2;
  for (const line of lines) {
    let textX = x + padX;
    if ((cell.align ?? 'left') === 'center') textX = x + (w - line.width) / 2;
    else if (cell.align === 'right') textX = x + w - padX - line.width;
    const baseline = yOf(ctx, lineY) - fontSize * s * 0.35;
    const text = line.segments.map((segment) => segment.text).join('');
    out.push(...textOps(text, textX, baseline, fontSize, color, Boolean(cell.bold), ctx));
    lineY += lineHeight;
  }
}

function drawTableItem(
  item: SceneTableItem,
  ctx: PdfBuildContext,
  out: string[],
): void {
  const s = ctx.scale;
  const rowCount = item.rows.length;
  const colCount = Math.max(1, ...item.rows.map((row) => row.length));
  const colW =
    item.colW && item.colW.length === colCount
      ? item.colW
      : Array.from({ length: colCount }, () => item.w / colCount);
  const rowH =
    item.rowH && item.rowH.length === rowCount
      ? item.rowH
      : Array.from({ length: rowCount }, () => item.h / rowCount);

  let y = item.y;
  for (let r = 0; r < rowCount; r += 1) {
    let x = item.x;
    const h = rowH[r] ?? item.h / rowCount;
    for (let c = 0; c < colCount; c += 1) {
      const w = colW[c] ?? item.w / colCount;
      const cell = item.rows[r]?.[c];
      const xPdf = xOf(ctx, x);
      const yPdf = yOf(ctx, y + h);
      if (cell?.fill) {
        const [fr, fg, fb] = hexToRgb(cell.fill.color);
        out.push(
          `${(fr / 255).toFixed(3)} ${(fg / 255).toFixed(3)} ${(fb / 255).toFixed(3)} rg`,
        );
        out.push(`${num(xPdf)} ${num(yPdf)} ${num(w * s)} ${num(h * s)} re f`);
      }
      out.push(rgbOperators(item.borderColor, true));
      out.push(`${num(1 * s)} w`);
      out.push(`${num(xPdf)} ${num(yPdf)} ${num(w * s)} ${num(h * s)} re S`);
      if (cell?.text) {
        drawTableCellText(item, cell, x, y, w, h, ctx, out);
      }
      x += w;
    }
    y += h;
  }
}

function roundedRectPathPdf(x: number, y: number, w: number, h: number, radius: number): string[] {
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  const k = 0.5522847498 * r;
  return [
    `${num(x + r)} ${num(y)} m`,
    `${num(x + w - r)} ${num(y)} l`,
    `${num(x + w - r + k)} ${num(y)} ${num(x + w)} ${num(y + r - k)} ${num(x + w)} ${num(
      y + r,
    )} c`,
    `${num(x + w)} ${num(y + h - r)} l`,
    `${num(x + w)} ${num(y + h - r + k)} ${num(x + w - r + k)} ${num(y + h)} ${num(
      x + w - r,
    )} ${num(y + h)} c`,
    `${num(x + r)} ${num(y + h)} l`,
    `${num(x + r - k)} ${num(y + h)} ${num(x)} ${num(y + h - r + k)} ${num(x)} ${num(
      y + h - r,
    )} c`,
    `${num(x)} ${num(y + r)} l`,
    `${num(x)} ${num(y + r - k)} ${num(x + r - k)} ${num(y)} ${num(x + r)} ${num(y)} c`,
    'h',
  ];
}

function ellipsePathPdf(x: number, y: number, w: number, h: number): string[] {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const kx = 0.5522847498 * rx;
  const ky = 0.5522847498 * ry;
  return [
    `${num(cx + rx)} ${num(cy)} m`,
    `${num(cx + rx)} ${num(cy + ky)} ${num(cx + kx)} ${num(cy + ry)} ${num(cx)} ${num(
      cy + ry,
    )} c`,
    `${num(cx - kx)} ${num(cy + ry)} ${num(cx - rx)} ${num(cy + ky)} ${num(cx - rx)} ${num(
      cy,
    )} c`,
    `${num(cx - rx)} ${num(cy - ky)} ${num(cx - kx)} ${num(cy - ry)} ${num(cx)} ${num(
      cy - ry,
    )} c`,
    `${num(cx + kx)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ky)} ${num(cx + rx)} ${num(
      cy,
    )} c`,
    'h',
  ];
}

function drawShapeItem(item: SceneShapeItem, ctx: PdfBuildContext, out: string[]): void {
  const s = ctx.scale;
  const rotation = item.rotation ?? 0;
  if (rotation) {
    const cx = xOf(ctx, item.x + item.w / 2);
    const cy = yOf(ctx, item.y + item.h / 2);
    const rad = (rotation * Math.PI) / 180;
    out.push('q');
    out.push(`1 0 0 1 ${num(cx)} ${num(cy)} cm`);
    out.push(
      `${num(Math.cos(rad))} ${num(Math.sin(rad))} ${num(-Math.sin(rad))} ${num(
        Math.cos(rad),
      )} 0 0 cm`,
    );
    out.push(`1 0 0 1 ${num(-cx)} ${num(-cy)} cm`);
  }
  const x = xOf(ctx, item.x);
  const y = yOf(ctx, item.y + item.h);
  const w = item.w * s;
  const h = item.h * s;
  if (item.shape === 'ellipse') {
    out.push(...ellipsePathPdf(x, y, w, h));
  } else if (item.shape === 'roundRect') {
    out.push(...roundedRectPathPdf(x, y, w, h, (item.radius ?? 12) * s));
  } else {
    out.push(`${num(x)} ${num(y)} ${num(w)} ${num(h)} re`);
  }
  if (item.fill) {
    const [r, g, b] = hexToRgb(item.fill.color);
    out.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`);
  }
  if (item.stroke) {
    out.push(rgbOperators(item.stroke.color, true));
    out.push(`${num(item.stroke.width * s)} w`);
    if (item.stroke.dash === 'dashed') {
      out.push(`[${num(item.stroke.width * s * 3)} ${num(item.stroke.width * s * 2)}] 0 d`);
    } else if (item.stroke.dash === 'dotted') {
      out.push(`[${num(item.stroke.width * s)} ${num(item.stroke.width * s * 2)}] 0 d`);
    } else {
      out.push('[] 0 d');
    }
  }
  if (item.fill && item.stroke) out.push('B');
  else if (item.fill) out.push('f');
  else if (item.stroke) out.push('S');
  else out.push('n');
  if (item.stroke) out.push('[] 0 d');
  if (rotation) out.push('Q');
}

function drawArrowHeadPdf(
  ctx: PdfBuildContext,
  tipX: number,
  tipY: number,
  fromX: number,
  fromY: number,
  stroke: SceneStroke,
  out: string[],
): void {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  const length = Math.max(8, stroke.width * 5);
  const half = length * 0.5;
  const backX = tipX - Math.cos(angle) * length;
  const backY = tipY - Math.sin(angle) * length;
  const p1: [number, number] = [tipX, tipY];
  const p2: [number, number] = [backX + Math.sin(angle) * half, backY - Math.cos(angle) * half];
  const p3: [number, number] = [backX - Math.sin(angle) * half, backY + Math.cos(angle) * half];
  const [r, g, b] = hexToRgb(stroke.color);
  out.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`);
  out.push(
    `${num(xOf(ctx, p1[0]))} ${num(yOf(ctx, p1[1]))} m ${num(xOf(ctx, p2[0]))} ${num(
      yOf(ctx, p2[1]),
    )} l ${num(xOf(ctx, p3[0]))} ${num(yOf(ctx, p3[1]))} l h f`,
  );
}

function drawLineItem(item: SceneLineItem, ctx: PdfBuildContext, out: string[]): void {
  const s = ctx.scale;
  const [x1, y1] = item.from;
  const [x2, y2] = item.to;
  out.push(rgbOperators(item.stroke.color, true));
  out.push(`${num(item.stroke.width * s)} w 1 J`);
  if (item.stroke.dash === 'dashed') {
    out.push(`[${num(item.stroke.width * s * 3)} ${num(item.stroke.width * s * 2)}] 0 d`);
  } else if (item.stroke.dash === 'dotted') {
    out.push(`[${num(item.stroke.width * s)} ${num(item.stroke.width * s * 2)}] 0 d`);
  } else {
    out.push('[] 0 d');
  }
  out.push(
    `${num(xOf(ctx, x1))} ${num(yOf(ctx, y1))} m ${num(xOf(ctx, x2))} ${num(
      yOf(ctx, y2),
    )} l S`,
  );
  out.push('[] 0 d');
  if (item.head) drawArrowHeadPdf(ctx, x2, y2, x1, y1, item.stroke, out);
  if (item.tail) drawArrowHeadPdf(ctx, x1, y1, x2, y2, item.stroke, out);
}

/* ==================== 图片资源 ==================== */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片加载失败'));
    image.src = src;
  });
}

interface JpegResource {
  bytes: Uint8Array;
  width: number;
  height: number;
}

async function imageToJpeg(dataUrl: string): Promise<JpegResource> {
  const image = await loadImage(dataUrl);
  const width = Math.max(1, image.naturalWidth || image.width);
  const height = Math.max(1, image.naturalHeight || image.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法创建图片转换画布');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const bytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92));
  return { bytes, width, height };
}

class PdfObjectStore {
  private objects: Array<Uint8Array | string | null> = [];

  alloc(): number {
    this.objects.push(null);
    return this.objects.length;
  }

  set(id: number, value: string | Uint8Array): void {
    this.objects[id - 1] = value;
  }

  serialize(): Uint8Array {
    const chunks: Uint8Array[] = [];
    let offset = 0;
    const push = (bytes: Uint8Array) => {
      chunks.push(bytes);
      offset += bytes.length;
    };
    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]));
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets: number[] = [];
    this.objects.forEach((value, index) => {
      const id = index + 1;
      if (value === null) throw new Error(`PDF 对象 ${id} 未初始化`);
      offsets[id] = offset;
      push(ascii(`${id} 0 obj\n`));
      push(typeof value === 'string' ? ascii(value) : value);
      push(ascii('\nendobj\n'));
    });
    const xrefOffset = offset;
    const count = this.objects.length;
    push(ascii(`xref\n0 ${count + 1}\n0000000000 65535 f \n`));
    for (let id = 1; id <= count; id += 1) {
      push(ascii(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`));
    }
    push(
      ascii(
        `trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      ),
    );
    return concatBytes(chunks);
  }
}

/** 生成保留可选中文字的矢量 PDF 字节 */
export async function buildVectorPdf(scenes: SlideScene[]): Promise<Uint8Array> {
  if (scenes.length === 0) throw new Error('没有可写入 PDF 的页面');
  const store = new PdfObjectStore();
  const catalogId = store.alloc();
  const pagesId = store.alloc();
  // 中文字体：STSong-Light + UniGB-UCS2-H（PDF 标准 CJK 字体，无需嵌入字体文件）；
  // 英文数字另用标准字体 Helvetica，避免系统宋体替换后字宽/字形不一致
  const fontId = store.alloc();
  const cidFontId = store.alloc();
  const descriptorId = store.alloc();
  const helveticaId = store.alloc();
  store.set(
    fontId,
    '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H ' +
      `/DescendantFonts [${cidFontId} 0 R] >>`,
  );
  store.set(
    cidFontId,
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light ' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> ' +
      `/FontDescriptor ${descriptorId} 0 R /DW 1000 >>`,
  );
  store.set(
    helveticaId,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  );
  store.set(
    descriptorId,
    '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 ' +
      '/FontBBox [-25 -254 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 ' +
      '/CapHeight 880 /StemV 93 >>',
  );

  const jpegCache = new Map<string, { resource: JpegResource; objectId: number }>();
  const pageIds: number[] = [];

  for (const scene of scenes) {
    const pageScale = PX_TO_PT;
    const widthPt = scene.width * pageScale;
    const heightPt = scene.height * pageScale;
    const ctx: PdfBuildContext = { pageHeightPt: heightPt, scale: pageScale };
    const out: string[] = [];
    const pageImages = new Map<number, string>();

    if (scene.background) {
      const [r, g, b] = hexToRgb(scene.background);
      out.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`);
      out.push(`0 0 ${num(widthPt)} ${num(heightPt)} re f`);
    }

    // 视频以首帧封面参与矢量 PDF 输出
    const items = scene.items.map((item) =>
      item.kind === 'video' ? { ...item, kind: 'image' as const, data: item.cover } : item,
    );
    for (const item of items) {
      switch (item.kind) {
        case 'text':
          drawTextItem(item, ctx, out);
          break;
        case 'table':
          drawTableItem(item, ctx, out);
          break;
        case 'shape':
          drawShapeItem(item, ctx, out);
          break;
        case 'line':
          drawLineItem(item, ctx, out);
          break;
        case 'image': {
          const imageItem: SceneImageItem = item;
          let entry = jpegCache.get(imageItem.data);
          if (!entry) {
            const resource = await imageToJpeg(imageItem.data);
            const objectId = store.alloc();
            const header = ascii(
              `<< /Type /XObject /Subtype /Image /Width ${resource.width} /Height ${resource.height} ` +
                `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${resource.bytes.length} >>\nstream\n`,
            );
            store.set(
              objectId,
              concatBytes([header, resource.bytes, ascii('\nendstream')]),
            );
            entry = { resource, objectId };
            jpegCache.set(imageItem.data, entry);
          }
          const name = `Im${entry.objectId}`;
          pageImages.set(entry.objectId, name);
          const s = pageScale;
          const rotation = imageItem.rotation ?? 0;
          const cx = xOf(ctx, imageItem.x + imageItem.w / 2);
          const cy = yOf(ctx, imageItem.y + imageItem.h / 2);
          out.push('q');
          if (rotation) {
            const rad = (rotation * Math.PI) / 180;
            out.push(`1 0 0 1 ${num(cx)} ${num(cy)} cm`);
            out.push(
              `${num(Math.cos(rad))} ${num(Math.sin(rad))} ${num(-Math.sin(rad))} ${num(
                Math.cos(rad),
              )} 0 0 cm`,
            );
            out.push(`1 0 0 1 ${num(-cx)} ${num(-cy)} cm`);
          }
          out.push(
            `${num(imageItem.w * s)} 0 0 ${num(imageItem.h * s)} ${num(
              xOf(ctx, imageItem.x),
            )} ${num(yOf(ctx, imageItem.y + imageItem.h))} cm /${name} Do`,
          );
          out.push('Q');
          break;
        }
        default:
          break;
      }
    }

    const content = out.join('\n');
    const contentId = store.alloc();
    store.set(contentId, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const pageId = store.alloc();
    pageIds.push(pageId);
    const xObjects =
      pageImages.size > 0
        ? ` /XObject << ${Array.from(pageImages.entries())
            .map(([objectId, name]) => `/${name} ${objectId} 0 R`)
            .join(' ')} >>`
        : '';
    store.set(
      contentId,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    );
    store.set(
      pageId,
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(widthPt)} ${num(
        heightPt,
      )}] /Resources << /Font << /F1 ${fontId} 0 R /F2 ${helveticaId} 0 R >>${xObjects} >> /Contents ${contentId} 0 R >>`,
    );
  }

  store.set(
    pagesId,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${
      pageIds.length
    } >>`,
  );
  store.set(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  return store.serialize();
}

export type { SceneItem };
