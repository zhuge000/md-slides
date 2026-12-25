import { describe, expect, it } from 'vitest';
import { createDeckMarkdown, splitFrontmatter, updateDeckMeta } from './frontmatter';
import { parseDeck } from './parseDeck';

describe('frontmatter', () => {
  it('拆分头部与正文', () => {
    const split = splitFrontmatter('---\ntitle: A\n---\n\n# H\n');
    expect(split.frontmatter).toContain('title: A');
    expect(split.body.trim()).toBe('# H');
    expect(splitFrontmatter('# 无头').frontmatter).toBeNull();
  });

  it('更新元信息时保留原有字段与正文', () => {
    const source = '---\ntitle: 原题\naspect: 16:9\ncustom: keep\n---\n\n# 正文\n';
    const next = updateDeckMeta(source, { theme: 'dark', font: 'serif', aspect: '4:3' });
    const parsed = parseDeck(next);
    expect(parsed.meta.title).toBe('原题');
    expect(parsed.meta.theme).toBe('dark');
    expect(parsed.meta.font).toBe('serif');
    expect(parsed.meta.aspect).toBe('4:3');
    expect(next).toContain('custom: keep');
    expect(parsed.slides[0]?.blocks[0]?.source).toBe('# 正文');
  });

  it('新建演示 Markdown 可被 parseDeck 正确解析', () => {
    const markdown = createDeckMarkdown({
      title: '新品发布',
      aspect: '4:3',
      theme: 'warm',
      font: 'serif',
    });
    const deck = parseDeck(markdown);
    expect(deck.meta.title).toBe('新品发布');
    expect(deck.meta.aspect).toBe('4:3');
    expect(deck.meta.theme).toBe('warm');
    expect(deck.meta.font).toBe('serif');
    expect(deck.slides.length).toBe(2);
  });
});
