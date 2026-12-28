import { describe, expect, it } from 'vitest';
import { computeDeckFoldRanges } from './foldRanges';

const md = `# 章节一

## 第一页

正文 A

---

## 第二页

正文 B

---

# 章节二

## 第三页

正文 C
`;

describe('computeDeckFoldRanges', () => {
  it('按章节与页面分别给出可折叠区间且保留标题行', () => {
    const ranges = computeDeckFoldRanges(md);
    expect(ranges.chapters).toHaveLength(2);
    expect(ranges.pages).toHaveLength(3);
    for (const range of [...ranges.chapters, ...ranges.pages]) {
      expect(range).not.toBeNull();
      if (!range) continue;
      expect(range.to).toBeGreaterThan(range.from);
      expect(md[range.from]).toBe('\n');
    }
    expect(md.slice(ranges.chapters[0]!.from, ranges.chapters[0]!.to)).toContain('## 第二页');
    expect(md.slice(ranges.chapters[0]!.from, ranges.chapters[0]!.to)).not.toContain('# 章节二');
    expect(md.slice(ranges.pages[0]!.from, ranges.pages[0]!.to)).toContain('正文 A');
    expect(md.slice(ranges.pages[0]!.from, ranges.pages[0]!.to)).not.toContain('## 第二页');
  });
});
