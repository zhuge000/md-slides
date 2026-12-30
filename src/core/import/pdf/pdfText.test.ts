import { describe, expect, it } from 'vitest';
import { pdfPageToMarkdown, type PdfTextItem } from './pdfText';

function item(str: string, x: number, y: number, size = 12): PdfTextItem {
  return { str, x, y, size };
}

describe('pdfPageToMarkdown', () => {
  it('按字号识别标题并保留正文与列表', () => {
    const items = [
      item('年度规划', 50, 60, 24),
      item('总体目标', 50, 110, 16),
      item('提升离线转换体验', 50, 150),
      item('• 支持 DOCX', 50, 190),
      item('• 支持 PDF', 50, 220),
    ];
    const md = pdfPageToMarkdown(items);
    expect(md).toContain('## 年度规划');
    expect(md).toContain('### 总体目标');
    expect(md).toContain('提升离线转换体验');
    expect(md).toContain('- 支持 DOCX');
  });

  it('按列对齐的行识别为 Markdown 表格', () => {
    const items = [
      item('指标', 50, 100), item('目标', 220, 100), item('状态', 390, 100),
      item('体积', 50, 130), item('13MB', 220, 130), item('完成', 390, 130),
      item('离线', 50, 160), item('无联网', 220, 160), item('完成', 390, 160),
    ];
    const md = pdfPageToMarkdown(items);
    expect(md).toContain('| 指标 | 目标 | 状态 |');
    expect(md).toContain('| 体积 | 13MB | 完成 |');
  });

  it('三列对齐数据保持为完整表格而不会被拆散', () => {
    const items = [
      item('季度', 50, 100), item('销量', 220, 100), item('同比', 390, 100),
      item('Q1', 50, 130), item('120', 220, 130), item('+8%', 390, 130),
      item('Q2', 50, 160), item('150', 220, 160), item('+25%', 390, 160),
    ];
    const md = pdfPageToMarkdown(items);
    expect(md).toContain('| 季度 | 销量 | 同比 |');
    expect(md).toContain('| Q2 | 150 | +25% |');
  });

  it('中文相邻文本项之间不插入空格', () => {
    const items = [
      item('离线', 50, 100), item('演示', 65, 100), item('文稿', 80, 100),
      item('正文', 50, 150),
    ];
    const md = pdfPageToMarkdown(items);
    expect(md).toContain('离线演示文稿');
    expect(md).not.toContain('离线 演示 文稿');
  });
});
