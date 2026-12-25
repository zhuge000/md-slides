/**
 * PPTX 基础导入：解析 OOXML 中的文本、图片、表格、基础形状与线条，
 * 生成可继续编辑的 Markdown + 同名 layout（frozen patch）。
 * 纯 TypeScript + JSZip，不依赖 Tauri / DOM。
 */
import JSZip from 'jszip';
import { parseDeck } from '@/core/markdown/parseDeck';
import type {
  ArrowElement,
  DividerElement,
  LayoutPatch,
  ShapeElement,
  SlideElement,
  SlidePatch,
  SlideSize,
  StrokeStyle,
} from '@/core/model/types';

export interface PptxImportedAsset {
  name: string;
  bytes: Uint8Array;
}

export interface ImportPptxOptions {
  title?: string;
  /** 生成 Markdown 中引用的资源目录名，例如 `<stem>_assets` */
  assetsDirName?: string;
}

export interface ImportPptxResult {
  markdown: string;
  layout: LayoutPatch;
  assets: PptxImportedAsset[];
  slideSize: SlideSize;
  slideCount: number;
  warnings: string[];
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ContentBlock {
  markdown: string;
  box?: Box;
}

interface ImportedSlide {
  contentBlocks: ContentBlock[];
  elements: SlideElement[];
}

const SUPPORTED_IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp']);

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_all, code) => String.fromCharCode(Number(code)));
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match ? decodeXml(match[1]) : null;
}

function parseBox(
  fragment: string,
  scaleX: number,
  scaleY: number,
): (Box & { flipH: boolean; flipV: boolean; rotation: number }) | null {
  const xfrm = /<a:xfrm\b([^>]*)>([\s\S]*?)<\/a:xfrm>/.exec(fragment);
  const xfrmOpen = xfrm ? `<a:xfrm${xfrm[1]}>` : /<a:xfrm\b[^>]*\/>/.exec(fragment)?.[0] ?? '';
  const body = xfrm?.[2] ?? fragment;
  const off = /<a:off\b[^>]*>/.exec(body);
  const ext = /<a:ext\b[^>]*>/.exec(body);
  if (!off || !ext) return null;
  const x = Number(attr(off[0], 'x') ?? '0');
  const y = Number(attr(off[0], 'y') ?? '0');
  const cx = Number(attr(ext[0], 'cx') ?? '0');
  const cy = Number(attr(ext[0], 'cy') ?? '0');
  if (![x, y, cx, cy].every(Number.isFinite)) return null;
  return {
    x: x * scaleX,
    y: y * scaleY,
    w: Math.max(1, cx * scaleX),
    h: Math.max(1, cy * scaleY),
    flipH: attr(xfrmOpen, 'flipH') === '1' || attr(xfrmOpen, 'flipH') === 'true',
    flipV: attr(xfrmOpen, 'flipV') === '1' || attr(xfrmOpen, 'flipV') === 'true',
    rotation: Number(attr(xfrmOpen, 'rot') ?? '0') / 60000,
  };
}

function parseColor(fragment: string): string | null {
  const solid = /<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill>/.exec(fragment);
  if (!solid) return null;
  const srgb = /<a:srgbClr\b[^>]*val="([0-9a-fA-F]{6})"/.exec(solid[1]);
  if (srgb) return srgb[1].toUpperCase();
  return null;
}

function parseLine(
  fragment: string,
): { color: string; width: number; dash: StrokeStyle['dash']; head: boolean; tail: boolean } | null {
  const line = /<a:ln\b([^>]*)>([\s\S]*?)<\/a:ln>/.exec(fragment);
  if (!line) return null;
  if (/<a:noFill\b/.test(line[2])) return null;
  const color = parseColor(line[2]);
  if (!color) return null;
  const widthEmu = Number(attr(`<a:ln${line[1]}>`, 'w') ?? '12700');
  const width = Math.max(1, Math.round(widthEmu / 9525));
  const dashRaw = /<a:prstDash\b[^>]*val="([^"]+)"/.exec(line[2])?.[1] ?? 'solid';
  const dash: StrokeStyle['dash'] =
    dashRaw === 'dash' || dashRaw === 'sysDash'
      ? 'dashed'
      : dashRaw === 'dot' || dashRaw === 'sysDot'
        ? 'dotted'
        : 'solid';
  const head = /<a:headEnd\b[^>]*type="(triangle|arrow|stealth)"/.test(line[2]);
  const tail = /<a:tailEnd\b[^>]*type="(triangle|arrow|stealth)"/.test(line[2]);
  return { color: `#${color.toLowerCase()}`, width, dash, head, tail };
}

function resolveRelationPath(baseDir: string, target: string): string {
  const parts = `${baseDir}/${target}`.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

async function parseRelations(
  zip: JSZip,
  relsPath: string,
  baseDir: string,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const file = zip.file(relsPath);
  if (!file) return map;
  const xml = await file.async('string');
  const re = /<Relationship\b[^>]*>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    const id = attr(match[0], 'Id');
    const target = attr(match[0], 'Target');
    const external = attr(match[0], 'TargetMode') === 'External';
    if (!id || !target || external) continue;
    const normalized = target.startsWith('/')
      ? target.replace(/^\/+/, '')
      : resolveRelationPath(baseDir, target);
    map.set(id, normalized);
  }
  return map;
}

async function listSlidePaths(zip: JSZip): Promise<string[]> {
  const presentation = await zip.file('ppt/presentation.xml')?.async('string');
  if (presentation) {
    const rels = await parseRelations(zip, 'ppt/_rels/presentation.xml.rels', 'ppt');
    const slideIds = Array.from(presentation.matchAll(/<p:sldId\b[^>]*>/g))
      .map((match) => attr(match[0], 'r:id'))
      .filter((id): id is string => Boolean(id))
      .map((id) => rels.get(id))
      .filter((path): path is string => Boolean(path));
    if (slideIds.length > 0) return slideIds;
  }
  const paths = Object.keys(zip.files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/.exec(a)?.[1] ?? 0);
      const nb = Number(/slide(\d+)\.xml$/.exec(b)?.[1] ?? 0);
      return na - nb;
    });
  return paths;
}

function extractParagraphs(txBody: string): { text: string; paragraphs: string[]; title: boolean } {
  const paragraphs: string[] = [];
  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRe.exec(txBody)) !== null) {
    const tRe = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
    let text = '';
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(pMatch[1])) !== null) {
      text += decodeXml(tMatch[1]);
    }
    paragraphs.push(text.replace(/\s+/g, ' ').trim());
  }
  const cleaned = paragraphs.filter((line) => line.length > 0);
  return {
    text: cleaned.join('\n'),
    paragraphs: cleaned,
    title: /<p:ph\b[^>]*type="(title|ctrTitle)"/.test(txBody),
  };
}

function escapeMarkdownText(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/^(\s*)(#{1,6}\s|>|[-*+]\s|\d+\.\s)/, '$1\\$2'))
    .join('\n');
}

function tableToMarkdown(rows: string[][]): string {
  if (rows.length === 0) return '';
  const colCount = Math.max(1, ...rows.map((row) => row.length));
  const normalize = (row: string[]) => {
    const cells = Array.from({ length: colCount }, (_, index) => {
      const value = (row[index] ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
      return value || ' ';
    });
    return `| ${cells.join(' | ')} |`;
  };
  const header = normalize(rows[0]);
  const separator = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = rows.slice(1).map(normalize);
  return [header, separator, ...body].join('\n');
}

function parseTableRows(block: string): string[][] {
  const rows: string[][] = [];
  const rowRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(block)) !== null) {
    const cells: string[] = [];
    const cellRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      const parts = Array.from(cellMatch[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)).map(
        (match) => decodeXml(match[1]),
      );
      cells.push(parts.join('').replace(/\s+/g, ' ').trim());
    }
    rows.push(cells);
  }
  return rows;
}

/** 解析 PPTX 字节并生成 Markdown + layout */
export async function importPptx(
  bytes: Uint8Array,
  options: ImportPptxOptions = {},
): Promise<ImportPptxResult> {
  const zip = await JSZip.loadAsync(bytes);
  const slidePaths = await listSlidePaths(zip);
  if (slidePaths.length === 0) {
    throw new Error('PPTX 中没有可导入的幻灯片');
  }
  const warnings: string[] = [];
  const assetsDirName = options.assetsDirName ?? 'imported_assets';
  const assets: PptxImportedAsset[] = [];
  let assetSeq = 0;

  const presentation = await zip.file('ppt/presentation.xml')?.async('string');
  const sldSz = presentation ? /<p:sldSz\b[^>]*>/.exec(presentation)?.[0] ?? '' : '';
  const emuW = Number(attr(sldSz, 'cx') ?? '12192000');
  const emuH = Number(attr(sldSz, 'cy') ?? '6858000');
  const ratio = emuW > 0 && emuH > 0 ? emuW / emuH : 16 / 9;
  const targetWidth = ratio >= 1.5 ? 1280 : 960;
  const slideSize: SlideSize = { w: targetWidth, h: 720 };
  const scaleX = targetWidth / emuW;
  const scaleY = 720 / emuH;

  const slides: ImportedSlide[] = [];

  for (let slideIndex = 0; slideIndex < slidePaths.length; slideIndex += 1) {
    const slidePath = slidePaths[slideIndex];
    const xml = await zip.file(slidePath)?.async('string');
    if (!xml) continue;
    const relsPath = slidePath.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels');
    const rels = await parseRelations(zip, relsPath, 'ppt/slides');
    const contentBlocks: ContentBlock[] = [];
    const elements: SlideElement[] = [];
    let elementSeq = 0;

    const shapeRe = /<p:(sp|pic|graphicFrame|cxnSp)\b[^>]*>[\s\S]*?<\/p:\1>/g;
    let shapeMatch: RegExpExecArray | null;
    while ((shapeMatch = shapeRe.exec(xml)) !== null) {
      const kind = shapeMatch[1];
      const block = shapeMatch[0];
      const box = parseBox(block, scaleX, scaleY);

      if (kind === 'pic') {
        const blip = /<a:blip\b[^>]*>/.exec(block)?.[0] ?? '';
        const embed = attr(blip, 'r:embed');
        const target = embed ? rels.get(embed) : undefined;
        const mediaFile = target ? zip.file(target) : null;
        if (!mediaFile || !box) {
          warnings.push(`第 ${slideIndex + 1} 页图片缺少媒体或坐标，已跳过`);
          continue;
        }
        const ext = (target?.split('.').pop() ?? 'png').toLowerCase();
        if (!SUPPORTED_IMAGE_EXT.has(ext)) {
          warnings.push(`第 ${slideIndex + 1} 页图片格式 ${ext} 暂不支持，已跳过`);
          continue;
        }
        assetSeq += 1;
        const assetName = `image-${assetSeq}.${ext}`;
        assets.push({ name: assetName, bytes: await mediaFile.async('uint8array') });
        contentBlocks.push({
          markdown: `![](${assetsDirName}/${assetName})`,
          box,
        });
        continue;
      }

      if (kind === 'graphicFrame') {
        if (!/<a:tbl\b/.test(block) || !box) continue;
        const rows = parseTableRows(block);
        if (rows.length === 0) continue;
        contentBlocks.push({ markdown: tableToMarkdown(rows), box });
        continue;
      }

      if (kind === 'cxnSp') {
        if (!box) continue;
        const line = parseLine(block) ?? {
          color: '#e8463a',
          width: 2,
          dash: 'solid' as const,
          head: false,
          tail: false,
        };
        let x1 = box.x;
        let y1 = box.y;
        let x2 = box.x + box.w;
        let y2 = box.y + box.h;
        if (box.flipH) [x1, x2] = [x2, x1];
        if (box.flipV) [y1, y2] = [y2, y1];
        const stroke: StrokeStyle = { color: line.color, width: line.width, dash: line.dash };
        elementSeq += 1;
        if (line.head || line.tail) {
          const arrow: ArrowElement = {
            id: `imp_${slideIndex}_${elementSeq}`,
            type: 'arrow',
            from: [Math.round(x1), Math.round(y1)],
            to: [Math.round(x2), Math.round(y2)],
            stroke,
            head: 'triangle',
            tail: line.tail ? 'triangle' : 'none',
            z: elementSeq,
          };
          elements.push(arrow);
        } else {
          const divider: DividerElement = {
            id: `imp_${slideIndex}_${elementSeq}`,
            type: 'divider',
            from: [Math.round(x1), Math.round(y1)],
            to: [Math.round(x2), Math.round(y2)],
            stroke,
            z: elementSeq,
          };
          elements.push(divider);
        }
        continue;
      }

      // p:sp：优先按文本处理，无文本时作为基础形状
      const txBody = /<p:txBody\b[^>]*>([\s\S]*?)<\/p:txBody>/.exec(block)?.[0] ?? '';
      const parsedText = txBody ? extractParagraphs(txBody) : { text: '', paragraphs: [], title: false };
      if (parsedText.text) {
        const isTitle =
          parsedText.title || /<p:ph\b[^>]*type="(title|ctrTitle)"/.test(block);
        const markdown = isTitle
          ? `# ${escapeMarkdownText(parsedText.text.replace(/\n/g, ' '))}`
          : escapeMarkdownText(parsedText.text);
        contentBlocks.push({ markdown, box: box ?? undefined });
        continue;
      }
      if (!box) continue;
      const geomTag = /<a:prstGeom\b[^>]*>/.exec(block)?.[0] ?? '';
      const preset = attr(geomTag, 'prst') ?? 'rect';
      if (preset.includes('line') || preset.includes('connector')) continue;
      const fill = parseColor(block) ?? 'none';
      const line = parseLine(block);
      const shapeKind = preset.includes('ellipse')
        ? 'ellipse'
        : preset.includes('roundRect')
          ? 'roundRect'
          : 'rect';
      const shape: ShapeElement = {
        id: `imp_${slideIndex}_${++elementSeq}`,
        type: 'shape',
        shape: shapeKind,
        x: Math.round(box.x),
        y: Math.round(box.y),
        w: Math.max(1, Math.round(box.w)),
        h: Math.max(1, Math.round(box.h)),
        fill: fill === 'none' ? 'none' : `#${fill.toLowerCase()}`,
        stroke: line
          ? { color: line.color, width: line.width, dash: line.dash }
          : undefined,
        radius: shapeKind === 'roundRect' ? 12 : undefined,
        z: elementSeq,
      };
      elements.push(shape);
    }

    if (contentBlocks.length === 0) {
      // 只有形状/线条的页面也需要保留在 Markdown 中
      contentBlocks.push({ markdown: '<!-- 导入页 -->' });
    }
    slides.push({ contentBlocks, elements });
  }

  const aspect = targetWidth === 1280 ? '16:9' : '4:3';
  const titleLine = options.title ? `title: ${JSON.stringify(options.title)}\n` : '';
  const frontmatter = `---\n${titleLine}aspect: ${aspect}\n---\n`;
  const slideMarkdowns = slides.map((slide) =>
    slide.contentBlocks.map((block) => block.markdown).join('\n\n'),
  );
  const markdown = `${frontmatter}\n${slideMarkdowns.join('\n\n---\n\n')}\n`;
  const deck = parseDeck(markdown);

  const layoutSlides: Record<string, SlidePatch> = {};
  slides.forEach((slide, slideIndex) => {
    const parsedBlocks = deck.slides[slideIndex]?.blocks ?? [];
    const boxes: NonNullable<SlidePatch['boxes']> = {};
    let matchedBlocks = 0;
    slide.contentBlocks.forEach((contentBlock, blockIndex) => {
      const parsed = parsedBlocks[blockIndex];
      if (!parsed) return;
      matchedBlocks += 1;
      if (contentBlock.box) {
        boxes[parsed.id] = {
          x: Math.round(contentBlock.box.x),
          y: Math.round(contentBlock.box.y),
          w: Math.max(8, Math.round(contentBlock.box.w)),
          h: Math.max(8, Math.round(contentBlock.box.h)),
        };
      }
    });
    if (matchedBlocks < slide.contentBlocks.length) {
      warnings.push(`第 ${slideIndex + 1} 页部分内容块解析数量不一致，已尽量保留坐标`);
    }
    if (Object.keys(boxes).length > 0 || slide.elements.length > 0) {
      layoutSlides[String(slideIndex)] = {
        mode: 'frozen',
        ...(Object.keys(boxes).length > 0 ? { boxes } : {}),
        ...(slide.elements.length > 0 ? { elements: slide.elements } : {}),
      };
    }
  });

  return {
    markdown,
    layout: { version: 1, slideSize, slides: layoutSlides },
    assets,
    slideSize,
    slideCount: slides.length,
    warnings,
  };
}
