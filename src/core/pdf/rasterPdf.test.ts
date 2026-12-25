import { describe, expect, it } from 'vitest';
import { buildRasterPdf } from './rasterPdf';

function asText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

describe('buildRasterPdf', () => {
  it('生成包含多页与 JPEG 流的 PDF 结构', () => {
    const jpeg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const jpeg2 = new Uint8Array([0xff, 0xd8, 0xff, 0x01, 0xd9]);
    const pdf = buildRasterPdf([
      { jpeg: jpeg1, width: 2560, height: 1440 },
      { jpeg: jpeg2, width: 2560, height: 1440 },
    ]);
    const text = asText(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text).toContain('/MediaBox [0 0 960.000 540.000]');
    expect(text).toContain('/Width 2560 /Height 1440');
    expect(text.match(/\/Type \/Page\b/g)?.length).toBe(2);
    expect(text).toContain('startxref');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('没有页面时抛出错误', () => {
    expect(() => buildRasterPdf([])).toThrow();
  });
});
