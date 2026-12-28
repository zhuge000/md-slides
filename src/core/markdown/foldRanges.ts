/**
 * 计算 Markdown 中章节（#）与页面（## / ---）的可折叠字符范围。
 * 供 MD 源码编辑器折叠与页面窗口章节折叠联动使用。
 */
import { parseDeck } from './parseDeck';

export interface FoldRange {
  from: number;
  to: number;
}

export interface DeckFoldRanges {
  /** 与 parseDeck().chapters 下标一一对应；无 # 标题的章节为 null */
  chapters: Array<FoldRange | null>;
  /** 与 parseDeck().slides 下标一一对应 */
  pages: Array<FoldRange | null>;
}

function lineEnd(text: string, offset: number): number {
  const index = text.indexOf('\n', offset);
  return index < 0 ? text.length : index;
}

function lineStart(text: string, offset: number): number {
  const index = text.lastIndexOf('\n', Math.max(0, offset - 1));
  return index < 0 ? 0 : index + 1;
}

function trimRangeEnd(text: string, from: number, to: number): number {
  let end = Math.max(from, Math.min(to, text.length));
  while (end > from && /\s/.test(text[end - 1])) end -= 1;
  return end;
}

export function computeDeckFoldRanges(markdown: string): DeckFoldRanges {
  const deck = parseDeck(markdown);
  const chapters = deck.chapters.map((chapter, index) => {
    if (!chapter.headingRange) return null;
    const from = lineEnd(markdown, chapter.headingRange.start);
    const nextStart = deck.chapters[index + 1]?.headingRange?.start ?? markdown.length;
    const lastSlideEnd = deck.slides[chapter.endSlide]?.range.end ?? from;
    const to = trimRangeEnd(
      markdown,
      from,
      Math.min(lineStart(markdown, nextStart), lastSlideEnd),
    );
    return to > from ? { from, to } : null;
  });
  const pages = deck.slides.map((slide) => {
    const body = markdown.slice(slide.range.start, slide.range.end);
    const subHeading = /^#{2,6}\s/m.exec(body);
    const headingOffset = subHeading
      ? slide.range.start + subHeading.index
      : slide.range.start;
    const from = lineEnd(markdown, headingOffset);
    const to = trimRangeEnd(markdown, from, slide.range.end);
    return to > from ? { from, to } : null;
  });
  return { chapters, pages };
}
