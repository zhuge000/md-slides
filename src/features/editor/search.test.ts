import { describe, expect, it } from 'vitest';
import { findMatches, replaceAllText } from './search';

describe('editor search', () => {
  it('查找全部匹配（默认不区分大小写）', () => {
    const doc = 'Hello hello HELLO';
    expect(findMatches(doc, 'hello').map((m) => [m.from, m.to])).toEqual([
      [0, 5],
      [6, 11],
      [12, 17],
    ]);
    expect(findMatches(doc, 'hello', { caseSensitive: true })).toHaveLength(1);
    expect(findMatches(doc, '')).toEqual([]);
  });

  it('把正则特殊字符按字面量匹配', () => {
    const doc = 'a.b axb a.b';
    const matches = findMatches(doc, 'a.b');
    expect(matches).toHaveLength(2);
  });

  it('全部替换返回替换次数与结果', () => {
    const result = replaceAllText('foo Foo bar', 'foo', 'baz');
    expect(result.text).toBe('baz baz bar');
    expect(result.count).toBe(2);
    expect(replaceAllText('abc', 'zzz', 'x').count).toBe(0);
  });
});
