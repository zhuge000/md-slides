import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { buildPptx } from './buildPptx';
import { parseCssColor, pxToPt } from './scene';

describe('scene 工具函数', () => {
  it('单位换算：像素到磅', () => {
    expect(pxToPt(16)).toBe(12);
    expect(pxToPt(30)).toBeCloseTo(22.5);
  });

  it('解析 CSS 颜色并保留透明度', () => {
    expect(parseCssColor('#1f2937')).toEqual({ hex: '1F2937', alpha: 1 });
    expect(parseCssColor('#fff')).toEqual({ hex: 'FFFFFF', alpha: 1 });
    expect(parseCssColor('rgb(232, 70, 58)')).toEqual({ hex: 'E8463A', alpha: 1 });
    const rgba = parseCssColor('rgba(0, 0, 0, 0.5)');
    expect(rgba?.hex).toBe('000000');
    expect(rgba?.alpha).toBeCloseTo(0.5);
    expect(parseCssColor('transparent')).toBeNull();
  });
});

describe('buildPptx', () => {
  it('生成包含文本、表格、形状与线条的合法 PPTX', async () => {
    const bytes = await buildPptx([
      {
        index: 0,
        width: 1280,
        height: 720,
        warnings: [],
        items: [
          {
            kind: 'text',
            x: 80,
            y: 64,
            w: 600,
            h: 100,
            paragraphs: [{ runs: [{ text: '示例标题', bold: true }] }],
            fontSize: 62,
            color: '111827',
            fontFace: 'Arial',
          },
          {
            kind: 'table',
            x: 80,
            y: 200,
            w: 400,
            h: 100,
            rows: [
              [
                { text: 'A', bold: true },
                { text: 'B', bold: true },
              ],
              [{ text: '1' }, { text: '2' }],
            ],
            fontSize: 24,
            color: '1F2937',
            borderColor: 'D1D5DB',
          },
          {
            kind: 'shape',
            shape: 'rect',
            x: 400,
            y: 300,
            w: 200,
            h: 100,
            stroke: { color: 'E8463A', width: 3, dash: 'dashed' },
          },
          {
            kind: 'line',
            from: [100, 400],
            to: [300, 360],
            stroke: { color: 'E8463A', width: 3, dash: 'solid' },
            head: true,
          },
          {
            kind: 'text',
            x: 80,
            y: 460,
            w: 500,
            h: 120,
            paragraphs: [
              { runs: [{ text: 'const a = 1;' }] },
              { runs: [{ text: '' }] },
              { runs: [{ text: 'const b = 2;' }] },
            ],
            fontSize: 22,
            color: '1F2937',
            fontFace: 'Consolas',
            fill: { color: 'F6F8FA' },
            line: { color: 'E5E7EB', width: 1, dash: 'solid' },
            margin: 16,
            lineSpacingMultiple: 1.1,
          },
        ],
      },
    ]);

    expect(bytes.length).toBeGreaterThan(5000);
    const zip = await JSZip.loadAsync(bytes);
    const presentation = await zip.file('ppt/presentation.xml')?.async('string');
    expect(presentation).toContain('sldSz');
    const slide = await zip.file('ppt/slides/slide1.xml')?.async('string');
    expect(slide).toContain('示例标题');
    expect(slide).toContain('<a:tbl>');
    expect(slide).toContain('E8463A');
  });

  it('视频块嵌入可播放 mp4 与封面图', async () => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==';
    const bytes = await buildPptx([
      {
        index: 0,
        width: 1280,
        height: 720,
        warnings: [],
        items: [
          {
            kind: 'video',
            x: 80,
            y: 200,
            w: 480,
            h: 270,
            data: 'data:video/mp4;base64,AAAA',
            cover: png,
          },
        ],
      },
    ]);
    const zip = await JSZip.loadAsync(bytes);
    const media = Object.keys(zip.files);
    expect(media.some((name) => name.endsWith('.mp4'))).toBe(true);
    expect(media.some((name) => name.endsWith('.png'))).toBe(true);
    const slide = await zip.file('ppt/slides/slide1.xml')?.async('string');
    expect(slide).toContain('videoFile');
  });

  it('为带 anim 的场景项写入 PowerPoint 原生 timing 动画', async () => {
    const bytes = await buildPptx([
      {
        index: 0,
        width: 1280,
        height: 720,
        warnings: [],
        items: [
          {
            kind: 'text',
            x: 80,
            y: 64,
            w: 600,
            h: 100,
            paragraphs: [{ runs: [{ text: '动画标题' }] }],
            fontSize: 40,
            color: '111827',
            anim: { in: { effect: 'fade', trigger: 'click', durationMs: 500 } },
          },
          {
            kind: 'shape',
            shape: 'rect',
            x: 100,
            y: 200,
            w: 200,
            h: 100,
            fill: { color: '2563EB' },
            anim: { in: { effect: 'wipe', direction: 'left', trigger: 'click', durationMs: 600 } },
          },
        ],
      },
    ]);
    const zip = await JSZip.loadAsync(bytes);
    const slide = await zip.file('ppt/slides/slide1.xml')?.async('string');
    expect(slide).toContain('<p:timing>');
    expect(slide).toContain('nodeType="clickEffect"');
    expect(slide).toContain('filter="fade"');
    expect(slide).toContain('filter="wipe(left)"');
  });

  it('行内字号覆盖会写入单独的 run 字号', async () => {
    const bytes = await buildPptx([
      {
        index: 0,
        width: 1280,
        height: 720,
        warnings: [],
        items: [
          {
            kind: 'text',
            x: 80,
            y: 64,
            w: 600,
            h: 100,
            paragraphs: [
              {
                runs: [
                  { text: '普通' },
                  { text: '大字', fontSize: 48, color: 'E8463A', bold: true },
                ],
              },
            ],
            fontSize: 30,
            color: '1F2937',
          },
        ],
      },
    ]);
    const zip = await JSZip.loadAsync(bytes);
    const slide = await zip.file('ppt/slides/slide1.xml')?.async('string');
    // 48px = 36pt，OOXML 字号为 3600
    expect(slide).toContain('sz="3600"');
    expect(slide).toContain('大字');
  });
});
