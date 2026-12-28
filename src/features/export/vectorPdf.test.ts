import { describe, expect, it } from 'vitest';
import type { SlideScene } from '@/core/pptx/scene';
import { buildVectorPdf } from './vectorPdf';

function sampleScene(): SlideScene {
  return {
    index: 0,
    width: 1280,
    height: 720,
    items: [
      {
        kind: 'text',
        x: 100,
        y: 100,
        w: 600,
        h: 80,
        fontSize: 24,
        color: '111827',
        lineHeight: 36,
        paragraphs: [
          {
            runs: [
              { text: 'ABC', color: '0070C0' },
              { text: 'DEF', color: 'FF0000' },
            ],
          },
        ],
      },
    ],
    warnings: [],
  };
}

function pdfText(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

describe('buildVectorPdf', () => {
  it('ASCII 使用 Helvetica 标准字体并按 WinAnsi 单字节编码，不再依赖 STSong 的 /W', async () => {
    const pdf = pdfText(await buildVectorPdf([sampleScene()]));
    expect(pdf).toContain('/BaseFont /Helvetica /Encoding /WinAnsiEncoding');
    expect(pdf).toContain('/DW 1000 >>');
    expect(pdf).not.toContain('/W [1 [');
    expect(pdf).toContain('/Font << /F1 3 0 R /F2 6 0 R >>');
  });

  it('片段定位与 PDF 字体度量一致，连续同色文本不会被拉开或重叠', async () => {
    const pdf = pdfText(await buildVectorPdf([sampleScene()]));
    // 第一个片段起点：100px * 0.75
    expect(pdf).toContain('BT /F2 18.00 Tf 0.000 0.439 0.753 rg 75.00 445.20 Td <414243> Tj ET');
    // 第二个片段起点 = 75 + (A 667 + B 667 + C 722)/1000 * 24px * 0.75 = 112.008pt
    expect(pdf).toContain('112.01 445.20 Td <444546> Tj ET');
  });

  it('中英混排按字符切换字体并保持累计定位', async () => {
    const scene = sampleScene();
    const item = scene.items[0];
    if (item.kind !== 'text') throw new Error('expected text item');
    item.paragraphs[0].runs = [{ text: '通过Python', color: '111827' }];
    const pdf = pdfText(await buildVectorPdf([scene]));
    // 两个中文字 × 1em × 24 × 0.75 = 36pt
    expect(pdf).toContain('<901a8fc7> Tj ET');
    expect(pdf).toContain('111.00 445.20 Td <507974686f6e> Tj ET');
  });
});
