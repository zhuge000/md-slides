import { describe, expect, it } from 'vitest';
import {
  clipboardToMarkdownTable,
  matrixToGfmTable,
  parseHtmlTableToMatrix,
  parseTsvToMatrix,
} from './clipboardTable';

describe('clipboardTable', () => {
  it('把 Excel 制表符文本转换为 GFM 表格', () => {
    const tsv = '姓名\t分数\t备注\n张三\t95\t优秀\n李四\t88\t';
    expect(clipboardToMarkdownTable('', tsv)).toBe(
      ['| 姓名 | 分数 | 备注 |', '| --- | --- | --- |', '| 张三 | 95 | 优秀 |', '| 李四 | 88 |  |'].join(
        '\n',
      ),
    );
  });

  it('解析 Excel 剪贴板 HTML 表格并处理合并单元格', () => {
    const html = `
      <table>
        <tr><th colspan="2">成绩</th><th>备注</th></tr>
        <tr><td rowspan="2">张三</td><td>95</td><td>优秀</td></tr>
        <tr><td>96</td><td></td></tr>
      </table>
    `;
    const matrix = parseHtmlTableToMatrix(html);
    expect(matrix).toEqual([
      ['成绩', '', '备注'],
      ['张三', '95', '优秀'],
      ['', '96', ''],
    ]);
    expect(clipboardToMarkdownTable(html, '')).toContain('| 张三 | 95 | 优秀 |');
  });

  it('转义单元格中的竖线与换行，并忽略普通文本', () => {
    expect(matrixToGfmTable([['a|b', 'c\nd']])).toBe('| a\\|b | c<br>d |\n| --- | --- |');
    expect(clipboardToMarkdownTable('', '普通文本')).toBeNull();
    expect(clipboardToMarkdownTable('', '单个\t单元格')).not.toBeNull();
    expect(parseTsvToMatrix('普通文本')).toBeNull();
    expect(clipboardToMarkdownTable('<table><tr><td>单格</td></tr></table>', '')).toBeNull();
  });
});
