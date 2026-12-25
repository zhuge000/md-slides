/**
 * 页面级操作：按页拆分、合并、排序、复制、删除。
 * 解析分页时复用 parseDeck 的 MD AST 结果，避免把代码块里的 `---` 误当分页。
 */
import type { LayoutPatch, SlideSize } from '@/core/model/types';
import { splitFrontmatter } from './frontmatter';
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
): SlideOpResult {
  return {
    markdown: joinDeck({ frontmatter: parts.frontmatter, slides: entries.map((e) => e.text) }),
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
  return buildResult(parts, entries, target);
}

/** 复制第 index 页，副本插入到其下方 */
export function duplicateSlide(markdown: string, index: number): SlideOpResult | null {
  const parts = splitDeck(markdown);
  if (index < 0 || index >= parts.slides.length) return null;
  const entries = parts.slides.map((text, i) => ({ text, source: i }));
  entries.splice(index + 1, 0, { text: entries[index].text, source: index });
  return buildResult(parts, entries, index + 1);
}

/** 删除第 index 页；仅剩一页时不删除 */
export function deleteSlide(markdown: string, index: number): SlideOpResult | null {
  const parts = splitDeck(markdown);
  if (parts.slides.length <= 1 || index < 0 || index >= parts.slides.length) return null;
  const entries = parts.slides.map((text, i) => ({ text, source: i }));
  entries.splice(index, 1);
  const nextSlide = Math.max(0, Math.min(index, entries.length - 1));
  return buildResult(parts, entries, nextSlide);
}
