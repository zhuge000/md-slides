/**
 * 页面级操作：按页拆分、合并、排序、复制、删除。
 * 解析分页时复用 parseDeck 的 MD AST 结果，避免把代码块里的 `---` 误当分页。
 */
import type { LayoutPatch, SlideSize } from '@/core/model/types';
import { splitFrontmatter, updateHiddenSlides } from './frontmatter';
import { parseDeck } from './parseDeck';

export interface DeckParts {
  frontmatter: string | null;
  slides: string[];
}

const PAGE_SEPARATOR = '\n\n---\n\n';

export function splitDeck(markdown: string): DeckParts {
  const { frontmatter } = splitFrontmatter(markdown);
  const parsed = parseDeck(markdown);
  const slides = parsed.slides.map((slide) =>
    markdown.slice(slide.range.start, slide.range.end).trim(),
  );
  return { frontmatter, slides };
}

export function joinDeck(parts: DeckParts): string {
  const header = parts.frontmatter ? `${parts.frontmatter.replace(/\s+$/, '')}\n\n` : '';
  const body = parts.slides.join(PAGE_SEPARATOR);
  return `${header}${body}\n`;
}

/** 剔除 frontmatter 中标记为隐藏的页面，保留其余页面与章节行 */
export function removeHiddenSlides(markdown: string): string {
  const hidden = parseDeck(markdown).meta.hiddenSlides;
  if (!hidden?.length) return markdown;
  const parts = splitDeck(markdown);
  return updateHiddenSlides(
    joinDeck({
      frontmatter: parts.frontmatter,
      slides: parts.slides.filter((_, index) => !hidden.includes(index + 1)),
    }),
    [],
  );
}

/** 按新页顺序重映射 frontmatter 中的 1-based 隐藏页码 */
function remapHiddenSlides(hidden: number[] | undefined, sources: number[]): number[] {
  if (!hidden?.length) return [];
  const hiddenSet = new Set(hidden);
  return sources.flatMap((source, index) => (hiddenSet.has(source + 1) ? [index + 1] : []));
}

/** 把 layout.slides 按“新页序号 → 旧页序号”的来源映射重排；来源为 -1 表示无覆盖 */
export function remapLayoutSlides(
  layout: LayoutPatch,
  sources: number[],
  slideSize: SlideSize,
): LayoutPatch {
  const slides: LayoutPatch['slides'] = {};
  sources.forEach((source, newIndex) => {
    if (source < 0) return;
    const patch = layout.slides[String(source)];
    if (patch) slides[String(newIndex)] = JSON.parse(JSON.stringify(patch));
  });
  return { ...layout, slideSize, slides };
}

export interface SlideOpResult {
  markdown: string;
  /** 新页序号 → 旧页序号来源映射 */
  sources: number[];
  nextSlide: number;
}

function buildResult(
  parts: DeckParts,
  entries: Array<{ text: string; source: number }>,
  nextSlide: number,
  hiddenSlides?: number[],
): SlideOpResult {
  const joined = joinDeck({ frontmatter: parts.frontmatter, slides: entries.map((e) => e.text) });
  return {
    markdown: hiddenSlides
      ? updateHiddenSlides(joined, remapHiddenSlides(hiddenSlides, entries.map((e) => e.source)))
      : joined,
    sources: entries.map((entry) => entry.source),
    nextSlide,
  };
}

/** 把第 from 页移动到 to 位置（均从 0 开始） */
export function moveSlide(markdown: string, from: number, to: number): SlideOpResult | null {
  const parts = splitDeck(markdown);
  if (from < 0 || from >= parts.slides.length) return null;
  const target = Math.max(0, Math.min(parts.slides.length - 1, to));
  if (target === from) return null;
  const entries = parts.slides.map((text, index) => ({ text, source: index }));
  const [moved] = entries.splice(from, 1);
  entries.splice(target, 0, moved);
  return buildResult(parts, entries, target, parseDeck(markdown).meta.hiddenSlides);
}

/**
 * 把多个页面整体移动到 insertBefore 所表示的间隙（原始索引语义）。
 * insertBefore 为「插入到原始第 insertBefore 页之前」；等于总页数时表示移到末尾。
 * 移动后按原始顺序连续排列，返回的新顺序由 buildResult 的 sources 交给 layout 重映射。
 */
export function moveSlides(
  markdown: string,
  indices: number[],
  insertBefore: number,
): SlideOpResult | null {
  const parts = splitDeck(markdown);
  const moving = new Set(
    indices.filter((index) => Number.isInteger(index) && index >= 0 && index < parts.slides.length),
  );
  if (moving.size === 0) return null;
  const entries = parts.slides.map((text, source) => ({ text, source }));
  const moved = entries.filter((entry) => moving.has(entry.source));
  const rest = entries.filter((entry) => !moving.has(entry.source));
  const beforeCount = Array.from(moving).filter((index) => index < insertBefore).length;
  const position = Math.max(0, Math.min(rest.length, insertBefore - beforeCount));
  const next = [...rest.slice(0, position), ...moved, ...rest.slice(position)];
  if (next.every((entry, index) => entry.source === index)) return null;
  return buildResult(parts, next, position, parseDeck(markdown).meta.hiddenSlides);
}

/** 复制第 index 页，副本插入到其下方 */
export function duplicateSlide(markdown: string, index: number): SlideOpResult | null {
  const parts = splitDeck(markdown);
  if (index < 0 || index >= parts.slides.length) return null;
  const entries = parts.slides.map((text, i) => ({ text, source: i }));
  entries.splice(index + 1, 0, { text: entries[index].text, source: index });
  return buildResult(parts, entries, index + 1, parseDeck(markdown).meta.hiddenSlides);
}

/** 删除第 index 页；仅剩一页时不删除 */
export function deleteSlide(markdown: string, index: number): SlideOpResult | null {
  return deleteSlides(markdown, [index]);
}

/** 批量删除指定页；至少保留一页 */
export function deleteSlides(markdown: string, indices: number[]): SlideOpResult | null {
  const parts = splitDeck(markdown);
  const removing = new Set(indices);
  if (parts.slides.length <= 1 || removing.size === 0) return null;
  const entries = parts.slides
    .map((text, source) => ({ text, source }))
    .filter((_, source) => !removing.has(source));
  if (entries.length === 0 || entries.length === parts.slides.length) return null;
  const nextSlide = Math.max(
    0,
    Math.min(Math.min(...removing), entries.length - 1),
  );
  return buildResult(parts, entries, nextSlide, parseDeck(markdown).meta.hiddenSlides);
}
