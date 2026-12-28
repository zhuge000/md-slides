import { describe, expect, it } from 'vitest';
import {
  findSlideIndexAtOffset,
  getBlockImage,
  getSlideTitle,
  getVisibleSlideIndices,
  isSlideHidden,
  parseDeck,
} from './parseDeck';

const sample = `---
title: 测试演示
aspect: 4:3
---

# 第一页

---

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

\`\`\`md
---
不是分页
---
\`\`\`

---

$$
a^2 + b^2 = c^2
$$

| A | B |
| - | - |
| 1 | 2 |

***

段落
`;

describe('parseDeck', () => {
  it('解析 frontmatter 并按 --- 分页', () => {
    const deck = parseDeck(sample);
    expect(deck.meta.title).toBe('测试演示');
    expect(deck.meta.aspect).toBe('4:3');
    expect(deck.slides).toHaveLength(3);
  });

  it('识别 mermaid、math、table，且代码围栏内的 --- 不分页', () => {
    const deck = parseDeck(sample);
    expect(deck.slides[1].blocks.map((b) => b.type)).toEqual(['mermaid', 'code']);
    expect(deck.slides[1].blocks[0].code).toContain('flowchart LR');
    const types = deck.slides[2].blocks.map((b) => b.type);
    expect(types).toContain('math');
    expect(types).toContain('table');
    // *** 不是 ---，保留为内容块
    expect(types).toContain('thematicBreak');
  });

  it('块 ID 稳定、格式正确且可复现', () => {
    const a = parseDeck(sample);
    const b = parseDeck(sample);
    const idsA = a.slides.map((s) => s.blocks.map((x) => x.id));
    const idsB = b.slides.map((s) => s.blocks.map((x) => x.id));
    expect(idsA).toEqual(idsB);
    for (const slide of a.slides) {
      for (const block of slide.blocks) {
        expect(block.id).toMatch(/^blk_[0-9a-f]{8}_\d+$/);
        expect(block.source.length).toBeGreaterThan(0);
        expect(block.range.end).toBeGreaterThan(block.range.start);
      }
    }
  });

  it('getSlideTitle 返回标题文本', () => {
    const deck = parseDeck(sample);
    expect(getSlideTitle(deck.slides[0])).toBe('第一页');
  });

  it('空文档至少返回一页', () => {
    const deck = parseDeck('');
    expect(deck.slides).toHaveLength(1);
    expect(deck.slides[0].blocks).toHaveLength(0);
  });

  it('记录每页字符范围并按光标偏移定位页面', () => {
    const md = '# 第一页\n\n---\n\n# 第二页\n';
    const deck = parseDeck(md);
    expect(deck.slides).toHaveLength(2);
    const [first, second] = deck.slides;
    expect(md.slice(first.range.start, first.range.end)).toContain('# 第一页');
    expect(md.slice(second.range.start, second.range.end)).toContain('# 第二页');
    expect(findSlideIndexAtOffset(deck.slides, 0)).toBe(0);
    expect(findSlideIndexAtOffset(deck.slides, second.range.start)).toBe(1);
    expect(findSlideIndexAtOffset(deck.slides, md.length)).toBe(1);
  });

  it('提取图片块地址与 alt 文本', () => {
    const deck = parseDeck('# 图\n\n![示意图](demo_assets/a.png)\n');
    const block = deck.slides[0].blocks[1];
    expect(getBlockImage(block)).toEqual({ src: 'demo_assets/a.png', alt: '示意图' });
  });

  it('记录块前空行数，空行不改变块 ID', () => {
    const tight = parseDeck('# 标题\n第一段\n');
    const loose = parseDeck('# 标题\n\n\n第一段\n');
    expect(tight.slides[0].blocks[1].blankBefore).toBe(0);
    expect(loose.slides[0].blocks[1].blankBefore).toBe(2);
    expect(loose.slides[0].blocks[1].id).toBe(tight.slides[0].blocks[1].id);
  });

  it('按 # 划分章节，页面标题取 ## 且章节标题不渲染', () => {
    const md = [
      '---',
      'hiddenSlides: [2]',
      '---',
      '# 章节一',
      '## 第一页',
      '正文 A',
      '',
      '---',
      '',
      '## 第二页',
      '正文 B',
      '',
      '---',
      '',
      '# 章节二',
      '## 第三页',
      '正文 C',
      '',
    ].join('\n');
    const deck = parseDeck(md);
    expect(deck.chapters).toHaveLength(2);
    expect(deck.chapters[0]).toMatchObject({ title: '章节一', startSlide: 0, endSlide: 1 });
    expect(deck.chapters[1]).toMatchObject({ title: '章节二', startSlide: 2, endSlide: 2 });
    expect(deck.slides[0].chapter).toBe(0);
    expect(deck.slides[2].chapter).toBe(1);
    expect(getSlideTitle(deck.slides[0])).toBe('第一页');
    expect(deck.slides[0].blocks.find((b) => b.chapterHeading)?.source).toBe('# 章节一');
    expect(deck.meta.hiddenSlides).toEqual([2]);
    expect(isSlideHidden(deck.meta, 0)).toBe(false);
    expect(isSlideHidden(deck.meta, 1)).toBe(true);
    expect(getVisibleSlideIndices(deck)).toEqual([0, 2]);
  });
});
