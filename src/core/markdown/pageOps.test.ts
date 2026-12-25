import { describe, expect, it } from 'vitest';
import { parseDeck, getSlideTitle } from './parseDeck';
import {
  deleteSlide,
  duplicateSlide,
  joinDeck,
  moveSlide,
  remapLayoutSlides,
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
});
