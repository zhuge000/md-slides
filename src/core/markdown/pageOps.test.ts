import { describe, expect, it } from 'vitest';
import { parseDeck, getSlideTitle } from './parseDeck';
import {
  deleteSlide,
  deleteSlides,
  duplicateSlide,
  joinDeck,
  moveSlide,
  moveSlides,
  remapLayoutSlides,
  removeHiddenSlides,
  splitDeck,
} from './pageOps';
import type { LayoutPatch } from '@/core/model/types';

const SAMPLE = `---
title: 测试
---

# 第一页

内容一

---

# 第二页

\`\`\`md
---
这不是分页
---
\`\`\`

---

# 第三页
`;

const FIVE_PAGES = ['一', '二', '三', '四', '五']
  .map((name) => `## 第${name}页\n\n${name}\n`)
  .join('\n---\n\n');

describe('pageOps', () => {
  it('拆分页面时保留 frontmatter 且不把代码块里的 --- 当分页', () => {
    const parts = splitDeck(SAMPLE);
    expect(parts.frontmatter).toContain('title: 测试');
    expect(parts.slides).toHaveLength(3);
    expect(parts.slides[1]).toContain('这不是分页');

    const rebuilt = joinDeck(parts);
    expect(rebuilt).toBe(SAMPLE);
    expect(parseDeck(rebuilt).slides).toHaveLength(3);
  });

  it('移动页面并保持标题顺序', () => {
    const result = moveSlide(SAMPLE, 0, 2);
    expect(result).not.toBeNull();
    const slides = parseDeck(result!.markdown).slides;
    expect(slides.map(getSlideTitle)).toEqual(['第二页', '第三页', '第一页']);
    expect(result!.nextSlide).toBe(2);
    expect(result!.sources).toEqual([1, 2, 0]);
  });

  it('复制页面插到原页下方', () => {
    const result = duplicateSlide(SAMPLE, 0);
    expect(result).not.toBeNull();
    const slides = parseDeck(result!.markdown).slides;
    expect(slides.map(getSlideTitle)).toEqual(['第一页', '第一页', '第二页', '第三页']);
    expect(result!.nextSlide).toBe(1);
    expect(result!.sources).toEqual([0, 0, 1, 2]);
  });

  it('删除页面，且不会删除最后仅剩的一页', () => {
    const result = deleteSlide(SAMPLE, 1);
    expect(result).not.toBeNull();
    const slides = parseDeck(result!.markdown).slides;
    expect(slides.map(getSlideTitle)).toEqual(['第一页', '第三页']);
    expect(result!.nextSlide).toBe(1);

    const single = '# 只有一页\n';
    expect(deleteSlide(single, 0)).toBeNull();
    expect(moveSlide(single, 0, 0)).toBeNull();
  });

  it('多选整组按插入点移动，保持组内原顺序并同步 sources', () => {
    const toEnd = moveSlides(FIVE_PAGES, [1, 3], 5);
    expect(toEnd).not.toBeNull();
    expect(parseDeck(toEnd!.markdown).slides.map(getSlideTitle)).toEqual([
      '第一页', '第三页', '第五页', '第二页', '第四页',
    ]);
    expect(toEnd!.sources).toEqual([0, 2, 4, 1, 3]);
    expect(toEnd!.nextSlide).toBe(3);

    const toStart = moveSlides(FIVE_PAGES, [2, 3], 0);
    expect(parseDeck(toStart!.markdown).slides.map(getSlideTitle)).toEqual([
      '第三页', '第四页', '第一页', '第二页', '第五页',
    ]);
    expect(toStart!.sources).toEqual([2, 3, 0, 1, 4]);
  });

  it('单页插入点语义与越界、原位、非法索引处理', () => {
    const moved = moveSlides(FIVE_PAGES, [0], 3);
    expect(parseDeck(moved!.markdown).slides.map(getSlideTitle)).toEqual([
      '第二页', '第三页', '第一页', '第四页', '第五页',
    ]);
    expect(moved!.sources).toEqual([1, 2, 0, 3, 4]);

    const clamped = moveSlides(FIVE_PAGES, [0], 99);
    expect(parseDeck(clamped!.markdown).slides.map(getSlideTitle)).toEqual([
      '第二页', '第三页', '第四页', '第五页', '第一页',
    ]);
    expect(moveSlides(FIVE_PAGES, [1, 2], 1)).toBeNull();
    expect(moveSlides(FIVE_PAGES, [9], 2)).toBeNull();
  });

  it('重排 layout 覆盖并深拷贝，复制页共享同一来源的副本', () => {
    const layout: LayoutPatch = {
      version: 1,
      slideSize: { w: 1280, h: 720 },
      slides: {
        '0': { mode: 'frozen', notes: 'n0', animOrder: ['a'] },
        '1': { mode: 'frozen', notes: 'n1' },
      },
    };
    const moved = remapLayoutSlides(layout, [1, 0], layout.slideSize);
    expect(moved.slides['0']?.notes).toBe('n1');
    expect(moved.slides['1']?.notes).toBe('n0');
    expect(moved.slides['1']).not.toBe(layout.slides['0']);

    const duplicated = remapLayoutSlides(layout, [0, 0, 1], layout.slideSize);
    expect(Object.keys(duplicated.slides)).toHaveLength(3);
    expect(duplicated.slides['0']?.notes).toBe('n0');
    expect(duplicated.slides['1']?.notes).toBe('n0');
    expect(duplicated.slides['2']?.notes).toBe('n1');
  });

  it('隐藏页过滤与页面重排同步维护 hiddenSlides 页码', () => {
    const md = `---
title: 隐藏测试
hiddenSlides: [2, 4]
---

## 第一页

A

---

## 第二页

B

---

## 第三页

C

---

## 第四页

D
`;
    expect(parseDeck(removeHiddenSlides(md)).slides.map(getSlideTitle)).toEqual(['第一页', '第三页']);
    expect(parseDeck(removeHiddenSlides(md)).meta.hiddenSlides).toBeUndefined();
    const removed = deleteSlides(md, [1]);
    expect(removed).not.toBeNull();
    expect(parseDeck(removed!.markdown).slides.map(getSlideTitle)).toEqual(['第一页', '第三页', '第四页']);
    expect(parseDeck(removed!.markdown).meta.hiddenSlides).toEqual([3]);
    const moved = moveSlide(md, 0, 3);
    expect(moved).not.toBeNull();
    expect(parseDeck(moved!.markdown).meta.hiddenSlides).toEqual([1, 3]);
    const groupMoved = moveSlides(md, [1, 3], 2);
    expect(groupMoved).not.toBeNull();
    expect(parseDeck(groupMoved!.markdown).slides.map(getSlideTitle)).toEqual([
      '第一页', '第二页', '第四页', '第三页',
    ]);
    expect(parseDeck(groupMoved!.markdown).meta.hiddenSlides).toEqual([2, 3]);
  });
});
