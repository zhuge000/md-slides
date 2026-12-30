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
  /** 沿用当前文稿主题，避免导入后重置为经典白 */
  theme?: string;
  /** 沿用当前文稿字体 */
  font?: string;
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
  isTitle?: boolean;
}

interface ImportedSlide {
  contentBlocks: ContentBlock[];
  elements: SlideElement[];
  notes?: string;
}

/** OOXML 主题色别名：tx1/bg1 等映射到 clrScheme 中的槽位 */
const SCHEME_ALIASES: Record<string, string> = {
  tx1: 'dk1',
  bg1: 'lt1',
  tx2: 'dk2',
  bg2: 'lt2',
};

/** 预置颜色的常见取值，用于 <a:prstClr> 兜底 */
const PRST_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  gray: '808080',
  ltGray: 'C0C0C0',
  dkGray: '404040',
};

/** prstDash 全量取值 → 应用支持的三种线型 */
const DASH_MAP: Record<string, StrokeStyle['dash']> = {
  solid: 'solid',
  dot: 'dotted',
  sysDot: 'dotted',
  dash: 'dashed',
  sysDash: 'dashed',
  lgDash: 'dashed',
  dashDot: 'dashed',
  sysDashDot: 'dashed',
  lgDashDot: 'dashed',
  lgDashDotDot: 'dashed',
  sysDashDotDot: 'dotted',
};

/** 可原样渲染的箭头端类型：其余类型按三角形近似并给出提示 */
const ARROW_END_TYPES = new Set(['triangle', 'stealth', 'diamond', 'oval']);

interface ArrowEnd {
  type: string;
  /** sm / med / lg */
  w?: string;
  len?: string;
}

interface LineInfo {
  color: string;
  width: number;
  dash: StrokeStyle['dash'];
  /** OOXML headEnd 为线段起点，tailEnd 为线段终点 */
  head: ArrowEnd | null;
  tail: ArrowEnd | null;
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

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match ? decodeXml(match[1]) : null;
}

function parseBox(
  fragment: string,
  transform: BoxTransform,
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
    x: transform.x0 + x * transform.sx,
    y: transform.y0 + y * transform.sy,
    w: Math.max(1, cx * transform.sx),
    h: Math.max(1, cy * transform.sy),
    flipH: attr(xfrmOpen, 'flipH') === '1' || attr(xfrmOpen, 'flipH') === 'true',
    flipV: attr(xfrmOpen, 'flipV') === '1' || attr(xfrmOpen, 'flipV') === 'true',
    rotation: Number(attr(xfrmOpen, 'rot') ?? '0') / 60000,
  };
}

/** 读取 ppt/theme/themeN.xml 的 clrScheme，把主题色槽位解析为 6 位十六进制色值 */
async function loadColorScheme(zip: JSZip): Promise<Map<string, string>> {
  const names = Object.keys(zip.files)
    .filter((path) => /^ppt\/theme\/theme\d+\.xml$/.test(path))
    .sort();
  for (const name of names) {
    const xml = await zip.file(name)?.async('string');
    if (!xml) continue;
    const scheme = /<a:clrScheme\b[^>]*>([\s\S]*?)<\/a:clrScheme>/.exec(xml)?.[1];
    if (!scheme) continue;
    const map = new Map<string, string>();
    const slotRe = /<a:(dk1|lt1|dk2|lt2|accent[1-6]|hlink|folHlink)\b[^>]*>([\s\S]*?)<\/a:\1>/g;
    for (const slot of scheme.matchAll(slotRe)) {
      const hex =
        /<a:srgbClr\b[^>]*val="([0-9a-fA-F]{6})"/.exec(slot[2])?.[1] ??
        /<a:sysClr\b[^>]*lastClr="([0-9a-fA-F]{6})"/.exec(slot[2])?.[1];
      if (hex) map.set(slot[1], hex.toUpperCase());
    }
    if (map.size > 0) return map;
  }
  return new Map();
}

function modifierValue(body: string, name: string): number | null {
  const match = new RegExp(`<a:${name}\\b[^>]*val="([\\d.]+)"`).exec(body);
  if (!match) return null;
  const raw = Number(match[1]);
  return Number.isFinite(raw) ? raw / 100000 : null;
}

function rgbToHex(r: number, g: number, b: number): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0').toUpperCase();
  return `${channel(r)}${channel(g)}${channel(b)}`;
}

/** 应用 lumMod / lumOff / tint / shade 修饰（OOXML 以千分之一百分比表示） */
function applyColorModifiers(hex: string, body: string): string {
  const lumMod = modifierValue(body, 'lumMod');
  const lumOff = modifierValue(body, 'lumOff');
  const tint = modifierValue(body, 'tint');
  const shade = modifierValue(body, 'shade');
  if (lumMod === null && lumOff === null && tint === null && shade === null) return hex;
  let r = parseInt(hex.slice(0, 2), 16);
  let g = parseInt(hex.slice(2, 4), 16);
  let b = parseInt(hex.slice(4, 6), 16);
  if (lumMod !== null || lumOff !== null) {
    const max = Math.max(r, g, b) / 255;
    const min = Math.min(r, g, b) / 255;
    let l = (max + min) / 2;
    const d = max - min;
    let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    const hue = (() => {
      if (d === 0) return 0;
      if (max === r / 255) return ((g - b) / 255 / d) % 6;
      if (max === g / 255) return (b - r) / 255 / d + 2;
      return (r - g) / 255 / d + 4;
    })();
    l = Math.max(0, Math.min(1, l * (lumMod ?? 1) + (lumOff ?? 0)));
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue % 2) + 2) % 2 - 1));
    const m = l - c / 2;
    const segment = Math.floor(((hue % 6) + 6) % 6);
    const rgb = [
      [c, x, 0],
      [x, c, 0],
      [0, c, x],
      [0, x, c],
      [x, 0, c],
      [c, 0, x],
    ][segment];
    [r, g, b] = rgb.map((value) => (value + m) * 255);
  }
  // tint 向白色混合，shade 向黑色混合
  if (tint !== null) {
    const amount = Math.max(0, Math.min(1, tint));
    [r, g, b] = [r, g, b].map((value) => value + (255 - value) * amount);
  }
  if (shade !== null) {
    const amount = Math.max(0, Math.min(1, 1 - shade));
    [r, g, b] = [r, g, b].map((value) => value * amount);
  }
  return rgbToHex(r, g, b);
}

/** 从 <a:solidFill> 内容里解析 srgbClr / schemeClr / sysClr / prstClr 及其修饰 */
function resolveOoxmlColor(fragment: string, scheme: Map<string, string>): string | null {
  const open = /<a:(srgbClr|schemeClr|sysClr|prstClr)\b([^>]*)>/.exec(fragment);
  if (!open) return null;
  const kind = open[1];
  const attrs = open[2];
  const tag = `<a:${kind}${attrs}>`;
  const body = /\/\s*$/.test(attrs)
    ? ''
    : (new RegExp(`^[\\s\\S]*?</a:${kind}>`).exec(fragment.slice(open.index + open[0].length))?.[0] ?? '');
  const val = attr(tag, 'val');
  let hex: string | null = null;
  if (kind === 'srgbClr') {
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) hex = val.toUpperCase();
  } else if (kind === 'schemeClr' && val) {
    hex = scheme.get(SCHEME_ALIASES[val] ?? val) ?? null;
  } else if (kind === 'sysClr') {
    const last = attr(tag, 'lastClr');
    if (last && /^[0-9a-fA-F]{6}$/.test(last)) hex = last.toUpperCase();
  } else if (kind === 'prstClr' && val) {
    hex = PRST_COLORS[val] ?? null;
  }
  return hex ? applyColorModifiers(hex, body) : null;
}

function parseColor(fragment: string, scheme: Map<string, string>): string | null {
  const solid = /<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill>/.exec(fragment);
  return solid ? resolveOoxmlColor(solid[1], scheme) : null;
}

/** 解析文字填充色：排除 <a:ln> 里的描边填充，避免误取成文字颜色 */
function parseTextFillColor(fragment: string | undefined, scheme: Map<string, string>): string | null {
  if (!fragment) return null;
  const cleaned = fragment
    .replace(/<a:ln\b[^>]*\/>/g, '')
    .replace(/<a:ln\b[^>]*>[\s\S]*?<\/a:ln>/g, '');
  return parseColor(cleaned, scheme);
}

function parseArrowEnd(fragment: string, tag: 'headEnd' | 'tailEnd'): ArrowEnd | null {
  const match = new RegExp(`<a:${tag}\\b([^>]*)\\/?>`).exec(fragment);
  if (!match) return null;
  const open = `<a:${tag}${match[1]}>`;
  return {
    type: attr(open, 'type') ?? 'none',
    w: attr(open, 'w') ?? undefined,
    len: attr(open, 'len') ?? undefined,
  };
}

/** 把 OOXML 箭头端类型映射到可渲染的 head 值；无箭头返回 none */
function mapArrowEnd(end: ArrowEnd | null): 'none' | 'triangle' | 'stealth' | 'diamond' | 'oval' {
  if (!end || end.type === 'none') return 'none';
  if (end.type === 'stealth' || end.type === 'diamond' || end.type === 'oval') return end.type;
  // triangle / arrow / open 等统一用三角形近似
  return 'triangle';
}

function parseLine(fragment: string, scheme: Map<string, string>): LineInfo | null {
  const match = /<a:ln\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:ln>)/.exec(fragment);
  if (!match) return null;
  const body = match[2] ?? '';
  if (/<a:noFill\b/.test(body)) return null;
  const color = resolveOoxmlColor(body, scheme);
  if (!color) return null;
  const widthEmu = Number(attr(`<a:ln${match[1]}>`, 'w') ?? '12700');
  const width = Math.max(1, Math.round(widthEmu / 9525));
  const dashRaw = /<a:prstDash\b[^>]*val="([^"]+)"/.exec(body)?.[1] ?? 'solid';
  return {
    color: `#${color.toLowerCase()}`,
    width,
    dash: DASH_MAP[dashRaw] ?? 'solid',
    head: parseArrowEnd(body, 'headEnd'),
    tail: parseArrowEnd(body, 'tailEnd'),
  };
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

/** 解析 slideLayout / slideMaster 中的占位符坐标，供 slide XML 自身无 xfrm 时继承 */
function parsePlaceholderBoxes(xml: string, transform: BoxTransform): Map<string, Box> {
  const result = new Map<string, Box>();
  const spRe = /<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g;
  let match: RegExpExecArray | null;
  while ((match = spRe.exec(xml)) !== null) {
    const block = match[0];
    const ph = /<p:ph\b[^>]*>/.exec(block)?.[0] ?? '';
    if (!ph) continue;
    const key = `${attr(ph, 'type') ?? 'body'}|${attr(ph, 'idx') ?? ''}`;
    const box = parseBox(block, transform);
    if (box) result.set(key, { x: box.x, y: box.y, w: box.w, h: box.h });
  }
  return result;
}

async function loadInheritedBoxes(
  zip: JSZip,
  slidePath: string,
  transform: BoxTransform,
): Promise<Map<string, Box>> {
  const relsPath = slidePath.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels');
  const rawRels = await zip.file(relsPath)?.async('string');
  let layoutPath: string | undefined;
  if (rawRels) {
    for (const match of rawRels.matchAll(/<Relationship\b[^>]*>/g)) {
      if (!/Type="[^"]*\/slideLayout"/.test(match[0])) continue;
      const target = attr(match[0], 'Target');
      if (target) {
        layoutPath = target.startsWith('/')
          ? target.replace(/^\/+/, '')
          : resolveRelationPath('ppt/slides', target);
      }
      break;
    }
  }
  const merged = new Map<string, Box>();
  if (!layoutPath) return merged;
  const layoutXml = await zip.file(layoutPath)?.async('string');
  if (layoutXml) {
    for (const [key, box] of parsePlaceholderBoxes(layoutXml, transform)) merged.set(key, box);
  }
  const layoutRelsPath = layoutPath.replace(
    /slideLayouts\/(slideLayout\d+\.xml)$/,
    'slideLayouts/_rels/$1.rels',
  );
  const layoutRels = await parseRelations(zip, layoutRelsPath, 'ppt/slideLayouts');
  for (const target of layoutRels.values()) {
    if (!/slideMasters\/slideMaster\d+\.xml$/.test(target)) continue;
    const masterXml = await zip.file(target)?.async('string');
    if (masterXml) {
      for (const [key, box] of parsePlaceholderBoxes(masterXml, transform)) {
        if (!merged.has(key)) merged.set(key, box);
      }
    }
    break;
  }
  return merged;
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

interface StyledRun {
  text: string;
  /** 6 位十六进制色值；为 null 时沿用默认文字颜色 */
  color: string | null;
}

function parseRunColor(runFragment: string, scheme: Map<string, string>, fallback: string | null): string | null {
  const rPr = /<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/.exec(runFragment)?.[0];
  return parseTextFillColor(rPr, scheme) ?? fallback;
}

function extractParagraphs(
  txBody: string,
  scheme: Map<string, string> = new Map(),
): { text: string; paragraphs: string[]; title: boolean } {
  const paragraphs: string[] = [];
  const plainLines: string[] = [];

  // 正文默认颜色：<a:lstStyle> 下的首个 defRPr
  const lstStyle = /<a:lstStyle\b[^>]*>([\s\S]*?)<\/a:lstStyle>/.exec(txBody)?.[1] ?? '';
  const bodyDefRPr = /<a:defRPr\b[^>]*\/>|<a:defRPr\b[^>]*>[\s\S]*?<\/a:defRPr>/.exec(lstStyle)?.[0];
  const bodyColor = parseTextFillColor(bodyDefRPr, scheme);

  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRe.exec(txBody)) !== null) {
    const pXml = pMatch[1];
    // 段落级默认颜色：<a:pPr><a:defRPr>
    const pPr = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/.exec(pXml)?.[0];
    const pDefRPr = pPr ? /<a:defRPr\b[^>]*\/>|<a:defRPr\b[^>]*>[\s\S]*?<\/a:defRPr>/.exec(pPr)?.[0] : undefined;
    const paragraphColor = parseTextFillColor(pDefRPr, scheme) ?? bodyColor;

    const runs: StyledRun[] = [];
    const runRe = /<a:(r|fld)\b[^>]*>([\s\S]*?)<\/a:\1>/g;
    let runMatch: RegExpExecArray | null;
    while ((runMatch = runRe.exec(pXml)) !== null) {
      const runXml = runMatch[0];
      const tRe = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
      let raw = '';
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRe.exec(runXml)) !== null) raw += decodeXml(tMatch[1]);
      const text = raw.replace(/\s+/g, ' ');
      if (!text) continue;
      runs.push({ text, color: parseRunColor(runXml, scheme, paragraphColor) });
    }

    // 去掉段落首尾空白，避免生成的 span 残留多余空格
    while (runs.length > 0 && !runs[0].text.trim()) runs.shift();
    while (runs.length > 0 && !runs[runs.length - 1].text.trim()) runs.pop();
    if (runs.length > 0) {
      runs[0].text = runs[0].text.replace(/^\s+/, '');
      runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '');
    }
    const styled = runs.filter((run) => run.text.length > 0);
    if (styled.length === 0) continue;

    const plain = styled.map((run) => run.text).join('');
    plainLines.push(plain);
    // 合并相邻的同色 run，避免同一句话被拆成多个重复的 color span
    const merged: StyledRun[] = [];
    for (const run of styled) {
      const prev = merged[merged.length - 1];
      if (prev && (prev.color ?? '') === (run.color ?? '')) {
        prev.text = `${prev.text}${run.text}`.replace(/\s+/g, ' ');
      } else {
        merged.push({ ...run });
      }
    }
    // 首个纯文本片段需要转义行首 Markdown 语法；带颜色的片段以 <span> 开头，本身就是安全的行首
    const line = merged
      .map((run, index) =>
        run.color
          ? `<span style="color: #${run.color.toLowerCase()}">${escapeHtmlText(run.text)}</span>`
          : index === 0
            ? escapeMarkdownText(run.text)
            : run.text,
      )
      .join('');
    paragraphs.push(line);
  }
  return {
    text: plainLines.join('\n'),
    paragraphs,
    title: /<p:ph\b[^>]*type="(title|ctrTitle)"/.test(txBody),
  };
}

/** 转义行首会触发块级语法的字符，并避免单独一行 --- 变成分页线 */
function escapeMarkdownText(line: string): string {
  const escaped = line.replace(/^(\s*)(#{1,6}\s|>|[-*+]\s|\d+\.\s|<)/, '$1\\$2');
  return /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(escaped)
    ? escaped.replace(/^(\s*)([-*_])/, '$1\\$2')
    : escaped;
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

function parseTableRows(block: string, scheme?: Map<string, string>): string[][] {
  const rows: string[][] = [];
  const rowRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(block)) !== null) {
    const cells: string[] = [];
    const cellRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      const parsed = extractParagraphs(cellMatch[1], scheme);
      cells.push(parsed.paragraphs.join(' ').replace(/\s+/g, ' ').trim());
    }
    rows.push(cells);
  }
  return rows;
}

/** 从 chart XML 的 strCache / numCache / strLit / numLit 中按 idx 读取点值 */
function chartPointValues(fragment: string): string[] {
  const cache =
    /<c:strCache\b[^>]*>([\s\S]*?)<\/c:strCache>|<c:numCache\b[^>]*>([\s\S]*?)<\/c:numCache>|<c:strLit\b[^>]*>([\s\S]*?)<\/c:strLit>|<c:numLit\b[^>]*>([\s\S]*?)<\/c:numLit>/.exec(
      fragment,
    );
  const body = cache ? (cache[1] ?? cache[2] ?? cache[3] ?? cache[4] ?? '') : '';
  const points = Array.from(body.matchAll(/<c:pt\b([^>]*)>([\s\S]*?)<\/c:pt>/g))
    .map((match) => ({
      idx: Number(attr(`<c:pt${match[1]}>`, 'idx') ?? '0'),
      value: decodeXml(/<c:v\b[^>]*>([\s\S]*?)<\/c:v>/.exec(match[2])?.[1] ?? '').trim(),
    }))
    .filter((point) => Number.isFinite(point.idx))
    .sort((a, b) => a.idx - b.idx);
  return points.map((point) => point.value);
}

/** 把 PPTX 内嵌图表的数据缓存转成 GFM 表格（保留数值，不保留图形外观） */
function parseChartRows(xml: string): string[][] {
  const series: Array<{ name: string; categories: string[]; values: string[] }> = [];
  for (const match of xml.matchAll(/<c:ser\b[^>]*>([\s\S]*?)<\/c:ser>/g)) {
    const fragment = match[1];
    const tx = /<c:tx\b[^>]*>([\s\S]*?)<\/c:tx>/.exec(fragment)?.[1] ?? '';
    const name = chartPointValues(tx)[0] ?? decodeXml(/<c:v\b[^>]*>([\s\S]*?)<\/c:v>/.exec(tx)?.[1] ?? '').trim();
    const cat = /<c:cat\b[^>]*>([\s\S]*?)<\/c:cat>/.exec(fragment)?.[1] ?? '';
    const val = /<c:val\b[^>]*>([\s\S]*?)<\/c:val>/.exec(fragment)?.[1] ?? '';
    series.push({ name, categories: chartPointValues(cat), values: chartPointValues(val) });
  }
  if (series.length === 0) return [];
  const categories = series[0].categories;
  const rowCount = Math.max(categories.length, ...series.map((item) => item.values.length));
  const rows: string[][] = [
    ['类别', ...series.map((item, index) => item.name || `系列${index + 1}`)],
  ];
  for (let i = 0; i < rowCount; i += 1) {
    rows.push([categories[i] ?? '', ...series.map((item) => item.values[i] ?? '')]);
  }
  return rows;
}

/** 读取 notesSlide 中的正文备注（忽略页码/页眉/页脚占位符） */
function extractNotesText(xml: string): string {
  const lines: string[] = [];
  for (const match of xml.matchAll(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g)) {
    const block = match[0];
    const ph = /<p:ph\b[^>]*>/.exec(block)?.[0] ?? '';
    if (!ph) continue;
    const type = attr(ph, 'type');
    const idx = attr(ph, 'idx');
    if (type !== 'body' && idx !== '1') continue;
    const txBody = /<p:txBody\b[^>]*>([\s\S]*?)<\/p:txBody>/.exec(block)?.[0] ?? '';
    if (!txBody) continue;
    const text = extractParagraphs(txBody).text.trim();
    if (text) lines.push(text);
  }
  return lines.join('\n').trim();
}

interface BoxTransform {
  x0: number;
  y0: number;
  sx: number;
  sy: number;
}

/** 拆分 XML 中同一层级的形状标签，避免嵌套 grpSp 被非贪婪正则截断 */
function splitTopLevelShapes(xml: string): Array<{ kind: string; block: string }> {
  const result: Array<{ kind: string; block: string }> = [];
  const openRe = /<p:(sp|pic|graphicFrame|cxnSp|grpSp)\b[^>]*>/g;
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(xml)) !== null) {
    const kind = match[1];
    const closeTag = `</p:${kind}>`;
    const nestedRe = new RegExp(`<p:${kind}\\b[^>]*>|${closeTag.replace('/', '\\/')}`, 'g');
    let depth = 1;
    let pos = openRe.lastIndex;
    nestedRe.lastIndex = pos;
    while (depth > 0) {
      const next = nestedRe.exec(xml);
      if (!next) break;
      depth += next[0] === closeTag ? -1 : 1;
      pos = nestedRe.lastIndex;
    }
    if (depth === 0) {
      result.push({ kind, block: xml.slice(match.index, pos) });
      openRe.lastIndex = pos;
    }
  }
  return result;
}

/** 由 grpSp 的 a:xfrm 合成组内坐标到逻辑像素的变换 */
function composeGroupTransform(block: string, parent: BoxTransform): BoxTransform | null {
  const xfrm = /<a:xfrm\b[^>]*>([\s\S]*?)<\/a:xfrm>/.exec(block)?.[1] ?? '';
  const off = /<a:off\b[^>]*>/.exec(xfrm)?.[0] ?? '';
  const ext = /<a:ext\b[^>]*>/.exec(xfrm)?.[0] ?? '';
  const chOff = /<a:chOff\b[^>]*>/.exec(xfrm)?.[0] ?? '';
  const chExt = /<a:chExt\b[^>]*>/.exec(xfrm)?.[0] ?? '';
  if (!off || !ext || !chOff || !chExt) return null;
  const gx = Number(attr(off, 'x'));
  const gy = Number(attr(off, 'y'));
  const gcx = Number(attr(ext, 'cx'));
  const gcy = Number(attr(ext, 'cy'));
  const cx = Number(attr(chOff, 'x'));
  const cy = Number(attr(chOff, 'y'));
  const ccx = Number(attr(chExt, 'cx'));
  const ccy = Number(attr(chExt, 'cy'));
  if (![gx, gy, gcx, gcy, cx, cy, ccx, ccy].every(Number.isFinite) || ccx <= 0 || ccy <= 0) {
    return null;
  }
  const ratioX = gcx / ccx;
  const ratioY = gcy / ccy;
  return {
    x0: parent.x0 + (gx - cx * ratioX) * parent.sx,
    y0: parent.y0 + (gy - cy * ratioY) * parent.sy,
    sx: ratioX * parent.sx,
    sy: ratioY * parent.sy,
  };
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
  const colorScheme = await loadColorScheme(zip);
  /** 不支持的几何形状：预设名 → 出现页集合 */
  const unsupportedGeometry = new Map<string, Set<number>>();
  const noteUnsupportedGeometry = (name: string, slide: number) => {
    const pages = unsupportedGeometry.get(name) ?? new Set<number>();
    pages.add(slide);
    unsupportedGeometry.set(name, pages);
  };
  /** 无法原样渲染、按三角形近似的箭头端类型 */
  const approximatedArrowEnds = new Set<string>();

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
  const hiddenSlides: number[] = [];
  const rootTransform: BoxTransform = { x0: 0, y0: 0, sx: scaleX, sy: scaleY };

  for (let slideIndex = 0; slideIndex < slidePaths.length; slideIndex += 1) {
    const slidePath = slidePaths[slideIndex];
    const xml = await zip.file(slidePath)?.async('string');
    if (!xml) continue;
    const relsPath = slidePath.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels');
    const rels = await parseRelations(zip, relsPath, 'ppt/slides');
    const inheritedBoxes = await loadInheritedBoxes(zip, slidePath, rootTransform);
    const sldTag = /<p:sld\b[^>]*>/.exec(xml)?.[0] ?? '';
    if (attr(sldTag, 'show') === '0') hiddenSlides.push(slideIndex + 1);
    const contentBlocks: ContentBlock[] = [];
    const elements: SlideElement[] = [];
    let elementSeq = 0;

    const processShapes = async (fragment: string, transform: BoxTransform): Promise<void> => {
      for (const { kind, block } of splitTopLevelShapes(fragment)) {
        if (kind === 'grpSp') {
          const groupTransform = composeGroupTransform(block, transform);
          if (groupTransform) {
            const innerStart = block.indexOf('>') + 1;
            const innerEnd = block.lastIndexOf('</p:grpSp>');
            await processShapes(block.slice(innerStart, innerEnd), groupTransform);
          } else {
            noteUnsupportedGeometry('grpSp', slideIndex + 1);
          }
          continue;
        }
        let box = parseBox(block, transform);

      if (kind === 'pic') {
        const blip = /<a:blip\b[^>]*>/.exec(block)?.[0] ?? '';
        const svgBlip = /<asvg:svgBlip\b[^>]*>/.exec(block)?.[0] ?? '';
        const embed = attr(blip, 'r:embed') ?? attr(svgBlip, 'r:embed');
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
        const cNvPr = /<p:cNvPr\b[^>]*>/.exec(block)?.[0] ?? '';
        const alt = (attr(cNvPr, 'descr') ?? '').replace(/[\r\n\[\]]/g, ' ').trim();
        contentBlocks.push({
          markdown: `![${alt}](${assetsDirName}/${assetName})`,
          box,
        });
        continue;
      }

      if (kind === 'graphicFrame') {
        if (!box) continue;
        if (/<a:tbl\b/.test(block)) {
          const rows = parseTableRows(block, colorScheme);
          if (rows.length === 0) continue;
          contentBlocks.push({ markdown: tableToMarkdown(rows), box });
          continue;
        }
        const chartTag = /<c:chart\b[^>]*>/.exec(block)?.[0] ?? '';
        const chartEmbed = chartTag ? attr(chartTag, 'r:id') : null;
        const chartPath = chartEmbed ? rels.get(chartEmbed) : undefined;
        const chartXml = chartPath ? await zip.file(chartPath)?.async('string') : undefined;
        if (!chartXml) continue;
        const rows = parseChartRows(chartXml);
        if (rows.length === 0) {
          warnings.push(`第 ${slideIndex + 1} 页图表没有可提取的数据，已跳过`);
          continue;
        }
        contentBlocks.push({ markdown: tableToMarkdown(rows), box });
        continue;
      }

      if (kind === 'cxnSp') {
        if (!box) continue;
        const line = parseLine(block, colorScheme) ?? {
          color: `#${(colorScheme.get('dk1') ?? '4b5563').toLowerCase()}`,
          width: 2,
          dash: 'solid' as StrokeStyle['dash'],
          head: null,
          tail: null,
        };
        let x1 = box.x;
        let y1 = box.y;
        let x2 = box.x + box.w;
        let y2 = box.y + box.h;
        if (box.flipH) [x1, x2] = [x2, x1];
        if (box.flipV) [y1, y2] = [y2, y1];
        const stroke: StrokeStyle = { color: line.color, width: line.width, dash: line.dash };
        // OOXML：headEnd 是线段起点，tailEnd 是终点；渲染器的 head/tail 分别是 markerEnd/markerStart
        const endType = mapArrowEnd(line.tail);
        const startType = mapArrowEnd(line.head);
        for (const end of [line.head, line.tail]) {
          if (end && end.type !== 'none' && !ARROW_END_TYPES.has(end.type)) {
            approximatedArrowEnds.add(end.type);
          }
        }
        elementSeq += 1;
        if (endType !== 'none' || startType !== 'none') {
          const arrow: ArrowElement = {
            id: `imp_${slideIndex}_${elementSeq}`,
            type: 'arrow',
            from: [Math.round(x1), Math.round(y1)],
            to: [Math.round(x2), Math.round(y2)],
            stroke,
            head: endType,
            tail: startType,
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
      const phTag = /<p:ph\b[^>]*>/.exec(block)?.[0] ?? '';
      const effectiveBox =
        box ??
        (phTag
          ? inheritedBoxes.get(
              `${attr(phTag, 'type') ?? 'body'}|${attr(phTag, 'idx') ?? ''}`,
            )
          : undefined);
      const txBody = /<p:txBody\b[^>]*>([\s\S]*?)<\/p:txBody>/.exec(block)?.[0] ?? '';
      const parsedText = txBody ? extractParagraphs(txBody, colorScheme) : { text: '', paragraphs: [], title: false };
      if (parsedText.text) {
        const isTitle =
          parsedText.title || /<p:ph\b[^>]*type="(title|ctrTitle)"/.test(block);
        const markdown = isTitle
          ? `## ${parsedText.paragraphs.join(' ')}`
          : parsedText.paragraphs.join('\n');
        contentBlocks.push({ markdown, box: effectiveBox, isTitle });
        continue;
      }
      box = effectiveBox
        ? {
            ...effectiveBox,
            flipH: box?.flipH ?? false,
            flipV: box?.flipV ?? false,
            rotation: box?.rotation ?? 0,
          }
        : null;
      if (!box) continue;
      const geomTag = /<a:prstGeom\b[^>]*>/.exec(block)?.[0] ?? '';
      const preset = attr(geomTag, 'prst') ?? (/<a:custGeom\b/.test(block) ? 'custGeom' : 'rect');
      const customGeometry = /<a:custGeom\b/.test(block);
      if (customGeometry) noteUnsupportedGeometry('custGeom', slideIndex + 1);
      if (preset.includes('line') || preset.includes('connector')) {
        noteUnsupportedGeometry(preset, slideIndex + 1);
        continue;
      }
      // 仅保留基础几何；其余形状按约定只提示、不保留外接框信息
      if (preset !== 'rect' && preset !== 'roundRect' && preset !== 'ellipse') {
        noteUnsupportedGeometry(preset, slideIndex + 1);
        continue;
      }
      const fill = parseColor(block, colorScheme) ?? 'none';
      const line = parseLine(block, colorScheme);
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
    };

    await processShapes(xml, rootTransform);
    const notesTarget = [...rels.values()].find((target) =>
      /notesSlides\/notesSlide\d+\.xml$/.test(target),
    );
    const notesXml = notesTarget ? await zip.file(notesTarget)?.async('string') : undefined;
    const notes = notesXml ? extractNotesText(notesXml) : '';

    if (contentBlocks.length === 0) {
      // 只有形状/线条的页面也需要保留在 Markdown 中
      contentBlocks.push({ markdown: '<!-- 导入页 -->' });
    }
    // 标题优先，其余按视觉位置（先 y 后 x）排序，避免标题悬在页尾被 --- 割裂
    contentBlocks.sort((a, b) => {
      if (Boolean(a.isTitle) !== Boolean(b.isTitle)) return a.isTitle ? -1 : 1;
      const ay = a.box?.y ?? Number.POSITIVE_INFINITY;
      const by = b.box?.y ?? Number.POSITIVE_INFINITY;
      if (ay !== by) return ay - by;
      return (a.box?.x ?? 0) - (b.box?.x ?? 0);
    });
    slides.push({ contentBlocks, elements, notes: notes || undefined });
  }

  if (unsupportedGeometry.size > 0) {
    const entries = [...unsupportedGeometry.entries()].map(([name, pages]) => {
      const list = [...pages];
      return `${name}（第 ${list.slice(0, 6).join('、')} 页${list.length > 6 ? ' 等' : ''}）`;
    });
    warnings.push(
      `暂不支持的形状已跳过：${entries.slice(0, 8).join('；')}${entries.length > 8 ? '…' : ''}`,
    );
  }
  if (approximatedArrowEnds.size > 0) {
    warnings.push(`箭头端类型 ${[...approximatedArrowEnds].join('、')} 暂不支持，已按三角形近似`);
  }

  const aspect = targetWidth === 1280 ? '16:9' : '4:3';
  const titleLine = options.title ? `title: ${JSON.stringify(options.title)}\n` : '';
  const themeLine = options.theme ? `theme: ${JSON.stringify(options.theme)}\n` : '';
  const fontLine = options.font ? `font: ${JSON.stringify(options.font)}\n` : '';
  const hiddenLine = hiddenSlides.length > 0 ? `hiddenSlides: [${hiddenSlides.join(', ')}]\n` : '';
  const frontmatter = `---\n${titleLine}${themeLine}${fontLine}${hiddenLine}aspect: ${aspect}\n---\n`;
  const slideMarkdowns = slides.map((slide) =>
    slide.contentBlocks.map((block) => block.markdown).join('\n\n'),
  );
  const markdown = `${frontmatter}\n${slideMarkdowns.join('\n\n---\n\n')}\n`;
  const deck = parseDeck(markdown);

  const layoutSlides: Record<string, SlidePatch> = {};
  slides.forEach((slide, slideIndex) => {
    const parsedBlocks = deck.slides[slideIndex]?.blocks ?? [];
    const boxes: NonNullable<SlidePatch['boxes']> = {};
    const usedBlocks = new Set<number>();
    let matchedBlocks = 0;
    slide.contentBlocks.forEach((contentBlock) => {
      const matchIndex = parsedBlocks.findIndex(
        (parsed, index) => !usedBlocks.has(index) && parsed.source === contentBlock.markdown,
      );
      const parsed = matchIndex >= 0 ? parsedBlocks[matchIndex] : undefined;
      if (!parsed) return;
      usedBlocks.add(matchIndex);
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
    if (Object.keys(boxes).length > 0 || slide.elements.length > 0 || slide.notes) {
      layoutSlides[String(slideIndex)] = {
        mode: 'frozen',
        ...(Object.keys(boxes).length > 0 ? { boxes } : {}),
        ...(slide.elements.length > 0 ? { elements: slide.elements } : {}),
        ...(slide.notes ? { notes: slide.notes } : {}),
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
