/**
 * 将导出场景模型（与 PPTX 共用）离屏光栅化为高分辨率画布，
 * 用于不依赖第三方库直接生成 PDF 页面图像。
 */
import type {
  SceneFill,
  SceneImageItem,
  SceneLineItem,
  SceneParagraph,
  SceneRun,
  SceneShapeItem,
  SceneStroke,
  SceneTableItem,
  SceneTextItem,
  SlideScene,
} from '@/core/pptx/scene';

const FONT_FALLBACK = `'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif`;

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

function fillCss(fill: SceneFill): string {
  const [r, g, b] = hexToRgb(fill.color);
  const alpha = 1 - (fill.transparency ?? 0) / 100;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function strokeCss(stroke: SceneStroke): string {
  const [r, g, b] = hexToRgb(stroke.color);
  const alpha = 1 - (stroke.transparency ?? 0) / 100;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function applyDash(ctx: CanvasRenderingContext2D, stroke: SceneStroke): void {
  if (stroke.dash === 'dashed') ctx.setLineDash([stroke.width * 3, stroke.width * 2]);
  else if (stroke.dash === 'dotted') ctx.setLineDash([stroke.width, stroke.width * 2]);
  else ctx.setLineDash([]);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function withRotation(
  ctx: CanvasRenderingContext2D,
  rotation: number | undefined,
  cx: number,
  cy: number,
  draw: () => void,
): void {
  ctx.save();
  if (rotation) {
    ctx.translate(cx, cy);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  draw();
  ctx.restore();
}

function fontFamily(face: string | undefined): string {
  if (!face) return FONT_FALLBACK;
  const safe = face.replace(/['"\\]/g, '');
  return `'${safe}', ${FONT_FALLBACK}`;
}

function runFont(
  run: SceneRun | undefined,
  paragraph: Partial<SceneParagraph> | undefined,
  item: SceneTextItem,
): string {
  const size = run?.fontSize ?? paragraph?.fontSize ?? item.fontSize;
  const weight =
    run?.bold || (run?.bold === undefined && (paragraph?.bold ?? false)) ? '700' : '400';
  const italic = run?.italic ? 'italic ' : '';
  return `${italic}${weight} ${size}px ${fontFamily(run?.fontFace ?? paragraph?.fontFace ?? item.fontFace)}`;
}

function runSize(
  run: SceneRun | undefined,
  paragraph: Partial<SceneParagraph> | undefined,
  item: SceneTextItem,
): number {
  return run?.fontSize ?? paragraph?.fontSize ?? item.fontSize;
}

function runColor(
  run: SceneRun | undefined,
  paragraph: Partial<SceneParagraph> | undefined,
  item: SceneTextItem,
): string {
  const [r, g, b] = hexToRgb(run?.color ?? paragraph?.color ?? item.color);
  return `rgb(${r}, ${g}, ${b})`;
}

const CJK_RE = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;

type RunToken = { text: string; run: SceneRun };

/** 把文本拆成可换行的最小单位：中文按字、英文按词、空格单独成 token */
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
  // 合并相邻同 run 的英文片段，避免逐字测量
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

interface TextLine {
  segments: Array<{ text: string; run: SceneRun; width: number }>;
  width: number;
}

function layoutParagraphLines(
  ctx: CanvasRenderingContext2D,
  paragraph: SceneParagraph,
  item: SceneTextItem,
  maxWidth: number,
): TextLine[] {
  const tokens = tokenizeRuns(paragraph.runs);
  const lines: TextLine[] = [];
  let current: TextLine = { segments: [], width: 0 };

  const pushLine = () => {
    // 去掉行尾空格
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
    const font = runFont(token.run, paragraph, item);
    ctx.font = font;
    let text = token.text;
    const width = ctx.measureText(text).width;
    const isSpace = !text.trim();
    if (current.width + width <= maxWidth + 0.5 || current.segments.length === 0) {
      if (isSpace && current.segments.length === 0) continue;
      if (width > maxWidth && text.length > 1) {
        // 超长英文单词/路径按字符拆开
        for (const ch of text) {
          ctx.font = font;
          const charWidth = ctx.measureText(ch).width;
          if (current.width + charWidth > maxWidth + 0.5 && current.segments.length > 0) pushLine();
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
          ctx.font = font;
          const charWidth = ctx.measureText(ch).width;
          if (current.width + charWidth > maxWidth + 0.5 && current.segments.length > 0) pushLine();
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

function drawTextItem(ctx: CanvasRenderingContext2D, item: SceneTextItem): void {
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  withRotation(ctx, item.rotation, cx, cy, () => {
    if (item.fill) {
      ctx.fillStyle = fillCss(item.fill);
      ctx.fillRect(item.x, item.y, item.w, item.h);
    }
    if (item.line) {
      ctx.strokeStyle = strokeCss(item.line);
      ctx.lineWidth = item.line.width;
      applyDash(ctx, item.line);
      ctx.strokeRect(item.x, item.y, item.w, item.h);
      ctx.setLineDash([]);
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
      const lines = layoutParagraphLines(ctx, paragraph, item, contentWidth);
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

    ctx.textBaseline = 'middle';
    for (const paragraph of prepared) {
      const startX = innerX + paragraph.indent;
      const contentWidth = Math.max(8, innerW - paragraph.indent);
      let lineIndex = 0;
      for (const line of paragraph.lines) {
        const lineY = cursorY + lineIndex * paragraph.lineHeight + paragraph.lineHeight / 2;
        let x = startX;
        if (paragraph.align === 'center') x = startX + (contentWidth - line.width) / 2;
        else if (paragraph.align === 'right') x = startX + (contentWidth - line.width);
        if (paragraph.bullet && lineIndex === 0) {
          const fontSize = paragraph.paragraph.fontSize ?? item.fontSize;
          ctx.font = `400 ${fontSize}px ${fontFamily(item.fontFace)}`;
          ctx.fillStyle = runColor(undefined, paragraph.paragraph, item);
          ctx.textAlign = 'right';
          ctx.fillText(paragraph.bullet, startX - 10, lineY);
          ctx.textAlign = 'left';
        }
        for (const segment of line.segments) {
          const run = segment.run;
          ctx.font = runFont(run, paragraph.paragraph, item);
          ctx.fillStyle = runColor(run, paragraph.paragraph, item);
          ctx.textAlign = 'left';
          ctx.fillText(segment.text, x, lineY);
          if (run.underline || run.strike) {
            const size = runSize(run, paragraph.paragraph, item);
            const color = runColor(run, paragraph.paragraph, item);
            ctx.strokeStyle = color;
            ctx.lineWidth = Math.max(1, size / 16);
            ctx.setLineDash([]);
            if (run.strike) {
              ctx.beginPath();
              ctx.moveTo(x, lineY);
              ctx.lineTo(x + segment.width, lineY);
              ctx.stroke();
            }
            if (run.underline) {
              ctx.beginPath();
              ctx.moveTo(x, lineY + size * 0.46);
              ctx.lineTo(x + segment.width, lineY + size * 0.46);
              ctx.stroke();
            }
          }
          x += segment.width;
        }
        lineIndex += 1;
      }
      cursorY += Math.max(1, paragraph.lines.length) * paragraph.lineHeight;
    }
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  });
}

function drawTableItem(ctx: CanvasRenderingContext2D, item: SceneTableItem): void {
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
      if (cell?.fill) {
        ctx.fillStyle = fillCss(cell.fill);
        ctx.fillRect(x, y, w, h);
      }
      ctx.strokeStyle = `#${item.borderColor}`;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.strokeRect(x + 0.5, y + 0.5, w, h);
      if (cell?.text) {
        const fontSize = cell.fontSize ?? item.fontSize;
        const font = `${cell.bold ? '700' : '400'} ${fontSize}px ${fontFamily(item.fontFace)}`;
        const color = cell.color ? `#${cell.color}` : `#${item.color}`;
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
          color: item.color,
          fontFace: item.fontFace,
        };
        const lines = layoutParagraphLines(ctx, paragraph, textItem, maxW);
        const totalH = lines.length * lineHeight;
        let lineY = y + Math.max(padY, (h - totalH) / 2) + lineHeight / 2;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        for (const line of lines) {
          let textX = x + padX;
          if ((cell.align ?? 'left') === 'center') textX = x + (w - line.width) / 2;
          else if (cell.align === 'right') textX = x + w - padX - line.width;
          ctx.font = font;
          ctx.fillStyle = color;
          ctx.fillText(line.segments.map((seg) => seg.text).join(''), textX, lineY);
          lineY += lineHeight;
        }
        ctx.textBaseline = 'alphabetic';
      }
      x += w;
    }
    y += h;
  }
}

function drawShapeItem(ctx: CanvasRenderingContext2D, item: SceneShapeItem): void {
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  withRotation(ctx, item.rotation, cx, cy, () => {
    if (item.shape === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(cx, cy, item.w / 2, item.h / 2, 0, 0, Math.PI * 2);
    } else if (item.shape === 'roundRect') {
      roundedRectPath(ctx, item.x, item.y, item.w, item.h, item.radius ?? 12);
    } else {
      ctx.beginPath();
      ctx.rect(item.x, item.y, item.w, item.h);
    }
    if (item.fill) {
      ctx.fillStyle = fillCss(item.fill);
      ctx.fill();
    }
    if (item.stroke) {
      ctx.strokeStyle = strokeCss(item.stroke);
      ctx.lineWidth = item.stroke.width;
      applyDash(ctx, item.stroke);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  fromX: number,
  fromY: number,
  stroke: SceneStroke,
): void {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  const length = Math.max(8, stroke.width * 5);
  const half = length * 0.5;
  const backX = tipX - Math.cos(angle) * length;
  const backY = tipY - Math.sin(angle) * length;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(backX + Math.sin(angle) * half, backY - Math.cos(angle) * half);
  ctx.lineTo(backX - Math.sin(angle) * half, backY + Math.cos(angle) * half);
  ctx.closePath();
  ctx.fillStyle = strokeCss(stroke);
  ctx.fill();
}

function drawLineItem(ctx: CanvasRenderingContext2D, item: SceneLineItem): void {
  const [x1, y1] = item.from;
  const [x2, y2] = item.to;
  ctx.strokeStyle = strokeCss(item.stroke);
  ctx.lineWidth = item.stroke.width;
  ctx.lineCap = 'round';
  applyDash(ctx, item.stroke);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (item.head) drawArrowHead(ctx, x2, y2, x1, y1, item.stroke);
  if (item.tail) drawArrowHead(ctx, x1, y1, x2, y2, item.stroke);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

async function drawImageItem(
  ctx: CanvasRenderingContext2D,
  item: SceneImageItem,
  cache: Map<string, HTMLImageElement>,
): Promise<void> {
  let img = cache.get(item.data);
  if (!img) {
    img = await loadImageElement(item.data);
    cache.set(item.data, img);
  }
  withRotation(ctx, item.rotation, item.x + item.w / 2, item.y + item.h / 2, () => {
    ctx.drawImage(img as HTMLImageElement, item.x, item.y, item.w, item.h);
  });
}

/** 将一页幻灯片场景渲染到白底高分辨率画布 */
export async function renderSceneToCanvas(
  scene: SlideScene,
  scale = 2,
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(scene.width * scale));
  canvas.height = Math.max(1, Math.round(scene.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 PDF 渲染画布');
  ctx.fillStyle = scene.background ? `#${scene.background.replace('#', '')}` : '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  const cache = new Map<string, HTMLImageElement>();
  // 视频以首帧封面参与光栅化（PDF / PNG / HTML 都是静态输出）
  const items = scene.items.map((item) =>
    item.kind === 'video' ? { ...item, kind: 'image' as const, data: item.cover } : item,
  );
  for (const item of items) {
    if (item.kind === 'text') drawTextItem(ctx, item);
    else if (item.kind === 'table') drawTableItem(ctx, item);
    else if (item.kind === 'shape') drawShapeItem(ctx, item);
    else if (item.kind === 'line') drawLineItem(ctx, item);
    else if (item.kind === 'image') await drawImageItem(ctx, item, cache);
  }
  return canvas;
}
