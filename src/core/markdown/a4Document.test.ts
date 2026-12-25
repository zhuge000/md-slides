import { describe, expect, it } from 'vitest';
import { paginateHeights, stripDeckSyntax, toXhtml } from './a4Document';

describe('A4 打印文档', () => {
  it('去掉 frontmatter 与 --- 分页，保留代码块内的 ---', () => {
    const md = [
      '---',
      'title: Test',
      '---',
      '# 标题',
      '',
      '第一段',
      '',
      '---',
      '',
      '```yaml',
      '---',
      'key: value',
      '```',
      '---',
    ].join('\n');
    expect(stripDeckSyntax(md)).toBe(
      ['# 标题', '', '第一段', '', '```yaml', '---', 'key: value', '```'].join('\n'),
    );
  });

  it('按高度流式分页并允许超高块独占一页', () => {
    expect(paginateHeights([100, 100, 100], 250, 10)).toEqual([[0, 1], [2]]);
    expect(paginateHeights([300, 50, 50], 250, 10)).toEqual([[0], [1, 2]]);
    expect(paginateHeights([], 250)).toEqual([]);
  });

  it('把 HTML 空元素转成 XHTML 自闭合形式', () => {
    expect(toXhtml('<p>文字<br>下一行<img src="a.png" alt="x"><hr></p>')).toBe(
      '<p>文字<br />下一行<img src="a.png" alt="x" /><hr /></p>',
    );
  });
});
