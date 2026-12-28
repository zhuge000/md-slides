/**
 * Markdown 文档 → 页面 + 内容块模型。
 * 只做解析与结构化，不依赖 React / DOM / Tauri。
 */
import type { Code, Heading, RootContent } from 'mdast';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkFrontmatter from 'remark-frontmatter';
import { parse as parseYaml } from 'yaml';
import type { Block, BlockType, Slide } from '@/core/model/types';

export interface DeckMeta {
  title?: string;
  theme?: string;
  aspect?: '16:9' | '4:3';
  font?: string;
  slideNumber?: boolean;
  /** 隐藏页的 1-based 页码；不参与放映与导出，仍可在编辑区查看 */
  hiddenSlides?: number[];
}

/** 由一级标题（#）划分的幻灯片章节 */
export interface DeckChapter {
  title: string;
  /** 章节起始页（0-based），首个章节可能为空标题 */
  startSlide: number;
  /** 章节结束页（含，0-based） */
  endSlide: number;
  /** 章节标题行在原始 Markdown 中的字符范围；无标题行时为 null */
  headingRange: { start: number; end: number } | null;
}

export interface ParsedBlock extends Block {
  /** 原始 Markdown 片段，供渲染与后续回写使用 */
  source: string;
  /** mdast 节点 */
  node: RootContent;
  /** mermaid 块的流程图源码（不含代码围栏） */
  code?: string;
  /** 该块之前紧邻的空行数：Markdown 空行不产生块，但可作为排版间距参与渲染 */
  blankBefore: number;
  /** 一级标题（#）仅作章节分组，不渲染进幻灯片 */
  chapterHeading?: boolean;
}

export interface ParsedSlide extends Omit<Slide, 'blocks'> {
  blocks: ParsedBlock[];
  /** 本页在原始 md 中的字符范围（用于页面栏与编辑器联动） */
  range: { start: number; end: number };
  /** 所属章节序号（0-based） */
  chapter: number;
}

export interface ParsedDeck {
  meta: DeckMeta;
  slides: ParsedSlide[];
  chapters: DeckChapter[];
}

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkFrontmatter, ['yaml']);

/** 仅独占一行的 --- 视为分页，其它分割线仍作为内容块 */
const PAGE_BREAK_RE = /^-{3,}$/;

function parseMeta(value: string): DeckMeta {
  let raw: unknown;
  try {
    raw = parseYaml(value);
  } catch {
    return {};
  }
  if (!raw || typeof raw !== 'object') return {};
  const data = raw as Record<string, unknown>;
  const meta: DeckMeta = {};
  if (typeof data.title === 'string') meta.title = data.title;
  if (typeof data.theme === 'string') meta.theme = data.theme;
  if (data.aspect === '16:9' || data.aspect === '4:3') meta.aspect = data.aspect;
  if (typeof data.font === 'string') meta.font = data.font;
  if (typeof data.slideNumber === 'boolean') meta.slideNumber = data.slideNumber;
  if (Array.isArray(data.hiddenSlides)) {
    const hidden = data.hiddenSlides
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 1);
    if (hidden.length > 0) meta.hiddenSlides = Array.from(new Set(hidden)).sort((a, b) => a - b);
  }
  return meta;
}

/** FNV-1a 32 位散列，输出 8 位十六进制 */
function hash8(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function getBlockType(node: RootContent): BlockType {
  const type = node.type as string;
  switch (type) {
    case 'heading':
      return 'heading';
    case 'paragraph': {
      const paragraph = node as unknown as { children?: Array<{ type: string }> };
      if (paragraph.children?.length === 1 && paragraph.children[0].type === 'image') {
        return 'image';
      }
      return 'paragraph';
    }
    case 'list':
      return 'list';
    case 'blockquote':
      return 'blockquote';
    case 'table':
      return 'table';
    case 'code': {
      const code = node as Code;
      return code.lang === 'mermaid' ? 'mermaid' : 'code';
    }
    case 'math':
      return 'math';
    case 'thematicBreak':
      return 'thematicBreak';
    case 'html':
      return 'html';
    default:
      return 'paragraph';
  }
}

/**
 * 统计块起始位置之前紧邻的空行数。
 * mdast 会把空行吞掉（不生成节点），因此要回看原始 Markdown 才能把它作为排版间距。
 */
function blankLinesBefore(markdown: string, start: number): number {
  const prefix = markdown.slice(0, start).replace(/\r/g, '');
  const lines = prefix.split('\n');
  if (prefix.endsWith('\n')) lines.pop();
  let count = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].trim() !== '') break;
    count += 1;
  }
  return count;
}

function toBlock(
  markdown: string,
  node: RootContent,
  occurrences: Map<string, number>,
): ParsedBlock | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return null;

  const source = markdown.slice(start, end).trim();
  const type = getBlockType(node);
  const digest = hash8(`${type}\n${source}`);
  const count = occurrences.get(digest) ?? 0;
  occurrences.set(digest, count + 1);

  const block: ParsedBlock = {
    id: `blk_${digest}_${count}`,
    type,
    range: { start, end },
    source,
    node,
    blankBefore: blankLinesBefore(markdown, start),
  };
  if (type === 'mermaid') {
    block.code = (node as Code).value;
  }
  return block;
}

interface RawSlide {
  nodes: RootContent[];
  start: number;
  end: number;
}

export function parseDeck(markdown: string): ParsedDeck {
  const tree = parser.parse(markdown);
  let meta: DeckMeta = {};
  const rawSlides: RawSlide[] = [];
  let current: RootContent[] = [];
  let pageStart = 0;

  for (const node of tree.children) {
    const type = node.type as string;
    if (type === 'yaml') {
      const value = (node as unknown as { value?: string }).value ?? '';
      meta = parseMeta(value);
      pageStart = node.position?.end.offset ?? pageStart;
      continue;
    }
    if (type === 'thematicBreak') {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) {
        const raw = markdown.slice(start, end).trim();
        if (PAGE_BREAK_RE.test(raw)) {
          rawSlides.push({ nodes: current, start: pageStart, end: start });
          current = [];
          pageStart = end;
          continue;
        }
      }
    }
    current.push(node);
  }
  rawSlides.push({ nodes: current, start: pageStart, end: markdown.length });

  // 清理首尾空页（例如 frontmatter 后紧跟 --- 或文件以 --- 结尾）
  while (rawSlides.length > 1 && rawSlides[rawSlides.length - 1].nodes.length === 0) {
    rawSlides.pop();
  }
  while (rawSlides.length > 1 && rawSlides[0].nodes.length === 0) {
    rawSlides.shift();
  }

  const chapters: DeckChapter[] = [];
  const slides: ParsedSlide[] = rawSlides.map((raw, index) => {
    const occurrences = new Map<string, number>();
    const blocks: ParsedBlock[] = [];
    let chapterHeading: { title: string; range: { start: number; end: number } } | null = null;
    for (const node of raw.nodes) {
      const isChapterNode = node.type === 'heading' && (node as Heading).depth === 1;
      if (isChapterNode && !chapterHeading) {
        const start = node.position?.start.offset ?? raw.start;
        const end = node.position?.end.offset ?? raw.start;
        chapterHeading = {
          title: nodePlainText(node as TextLikeNode).trim(),
          range: { start, end },
        };
      }
      const block = toBlock(markdown, node, occurrences);
      if (block) {
        if (isChapterNode) block.chapterHeading = true;
        blocks.push(block);
      }
    }
    if (chapterHeading) {
      chapters.push({
        title: chapterHeading.title,
        startSlide: index,
        endSlide: index,
        headingRange: chapterHeading.range,
      });
    } else if (chapters.length === 0) {
      chapters.push({ title: '', startSlide: 0, endSlide: index, headingRange: null });
    } else {
      chapters[chapters.length - 1].endSlide = index;
    }
    return {
      index,
      mode: 'auto',
      blocks,
      range: { start: raw.start, end: raw.end },
      chapter: chapters.length - 1,
    };
  });

  return { meta, slides, chapters };
}

/** 判断某页（0-based）是否被隐藏；frontmatter 中保存的是 1-based 页码 */
export function isSlideHidden(meta: DeckMeta, slideIndex: number): boolean {
  return meta.hiddenSlides?.includes(slideIndex + 1) ?? false;
}

/** 返回所有未隐藏页的 0-based 序号，保持原有顺序 */
export function getVisibleSlideIndices(deck: ParsedDeck): number[] {
  return deck.slides
    .map((_, index) => (isSlideHidden(deck.meta, index) ? -1 : index))
    .filter((index) => index >= 0);
}

/** 根据编辑器光标偏移定位所在页 */
export function findSlideIndexAtOffset(slides: ParsedSlide[], offset: number): number {
  if (slides.length === 0) return 0;
  for (let index = 0; index < slides.length; index += 1) {
    const range = slides[index].range;
    if (offset <= range.end) {
      if (offset < range.start && index > 0) return index - 1;
      return index;
    }
  }
  return slides.length - 1;
}

export interface BlockImageInfo {
  src: string;
  alt: string;
}

interface ImageLikeNode {
  type?: string;
  url?: string;
  alt?: string;
  children?: ImageLikeNode[];
}

/** 按文档顺序收集一个 Markdown 块内所有图片（含段落/列表等行内图片） */
export function getBlockImages(block: ParsedBlock): BlockImageInfo[] {
  const images: BlockImageInfo[] = [];
  const walk = (node: ImageLikeNode | undefined) => {
    if (!node) return;
    if (node.type === 'image') {
      if (typeof node.url === 'string' && node.url.length > 0) {
        images.push({ src: node.url, alt: node.alt ?? '' });
      }
      return;
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) walk(child);
    }
  };
  walk(block.node as unknown as ImageLikeNode);
  return images;
}

/** 取 Markdown 图片块的第一张图片地址与 alt 文本 */
export function getBlockImage(block: ParsedBlock): BlockImageInfo | null {
  return getBlockImages(block)[0] ?? null;
}

interface TextLikeNode {
  type?: string;
  value?: string;
  children?: unknown[];
}

function nodePlainText(node: TextLikeNode): string {
  // 内联 HTML 标签（如 <span style="color: …">）不属于可见文字
  if (node.type === 'html') return '';
  if (typeof node.value === 'string') return node.value;
  if (Array.isArray(node.children)) {
    return node.children.map((child) => nodePlainText(child as TextLikeNode)).join('');
  }
  return '';
}

/** 取一页的标题（优先第一个标题块，其次第一段），用于页面列表展示 */
export function getSlideTitle(slide: ParsedSlide): string {
  const heading =
    slide.blocks.find((block) => block.type === 'heading' && !block.chapterHeading) ??
    slide.blocks.find((block) => block.type === 'heading');
  const target = heading ?? slide.blocks.find((block) => block.type === 'paragraph');
  if (!target) return '';
  return nodePlainText(target.node as TextLikeNode).trim();
}
