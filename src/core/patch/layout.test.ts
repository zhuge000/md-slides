import { describe, expect, it } from 'vitest';
import { createEmptyLayout, parseLayout, serializeLayout } from './layout';

const size = { w: 1280, h: 720 };

describe('parseLayout', () => {
  it('文件缺失时回退为可写的空布局', () => {
    const result = parseLayout(null, size);
    expect(result.status).toBe('missing');
    expect(result.writable).toBe(true);
    expect(result.patch.slides).toEqual({});
  });

  it('解析合法 layout 并保留覆盖数据', () => {
    const raw = JSON.stringify({
      version: 1,
      slideSize: { w: 1280, h: 720 },
      slides: {
        '0': {
          mode: 'frozen',
          boxes: { blk_12345678_0: { x: 80, y: 120, w: 620, h: 180, style: { fontSize: 28 } } },
          elements: [
            {
              id: 'el_001',
              type: 'shape',
              shape: 'rect',
              x: 520,
              y: 300,
              w: 260,
              h: 120,
              fill: 'none',
              stroke: { color: '#e8463a', width: 3, dash: 'solid' },
              z: 10,
            },
          ],
        },
      },
    });
    const result = parseLayout(raw, size);
    expect(result.status).toBe('ok');
    expect(result.writable).toBe(true);
    expect(result.patch.slides['0'].boxes?.blk_12345678_0.x).toBe(80);
  });

  it('JSON 损坏时回退且不覆盖原文件', () => {
    const result = parseLayout('{ broken', size);
    expect(result.status).toBe('invalid');
    expect(result.writable).toBe(false);
    expect(result.message).toContain('JSON');
    expect(result.patch.slides).toEqual({});
  });

  it('不支持的版本回退且不覆盖原文件', () => {
    const result = parseLayout(JSON.stringify({ version: 2, slideSize: size, slides: {} }), size);
    expect(result.status).toBe('unsupported');
    expect(result.writable).toBe(false);
    expect(result.message).toContain('version 1');
  });

  it('为手写元素补默认值并允许旋转字段', () => {
    const raw = JSON.stringify({
      version: 1,
      slideSize: size,
      slides: {
        '0': {
          mode: 'frozen',
          elements: [
            { id: 'box', type: 'shape', x: 10, y: 20, w: 100, h: 60, rotation: 15 },
            { id: 'line', type: 'arrow', from: [10, 10], to: [100, 40] },
          ],
        },
      },
    });
    const result = parseLayout(raw, size);
    expect(result.status).toBe('ok');
    const elements = result.patch.slides['0'].elements ?? [];
    expect(elements[0]).toMatchObject({ shape: 'rect', fill: 'none', rotation: 15, z: 0 });
    expect(elements[1]).toMatchObject({ head: 'triangle', z: 1 });
    expect(elements[1].type === 'arrow' && elements[1].stroke.color).toBe('#e8463a');
  });

  it('元素结构不合法时判定为 invalid', () => {
    const raw = JSON.stringify({
      version: 1,
      slideSize: size,
      slides: { '0': { mode: 'frozen', elements: [{ id: 'el', type: 'arrow', z: 1 }] } },
    });
    const result = parseLayout(raw, size);
    expect(result.status).toBe('invalid');
    expect(result.message).toContain('elements[0]');
  });
});

describe('serializeLayout', () => {
  it('支持隐藏块列表与图片元素的来源块 ID', () => {
    const layout = createEmptyLayout(size);
    layout.slides['0'] = {
      mode: 'frozen',
      hiddenBlocks: ['blk_11111111_0'],
      elements: [
        {
          id: 'el_img',
          type: 'image',
          x: 0,
          y: 0,
          w: 100,
          h: 80,
          src: 'demo_assets/a.png',
          z: 1,
          sourceBlockId: 'blk_11111111_0',
          sourceOccurrence: 1,
        },
      ],
    };
    const parsed = parseLayout(serializeLayout(layout), size);
    expect(parsed.status).toBe('ok');
    expect(parsed.patch.slides['0'].hiddenBlocks).toEqual(['blk_11111111_0']);
    const element = parsed.patch.slides['0'].elements?.[0];
    expect(element?.type === 'image' ? element.sourceBlockId : null).toBe('blk_11111111_0');
    expect(element?.type === 'image' ? element.sourceOccurrence : null).toBe(1);
  });

  it('拒绝非法的 sourceOccurrence', () => {
    const raw = JSON.stringify({
      version: 1,
      slideSize: size,
      slides: {
        '0': {
          mode: 'frozen',
          elements: [
            {
              id: 'el_img',
              type: 'image',
              x: 0,
              y: 0,
              w: 100,
              h: 80,
              src: 'demo_assets/a.png',
              sourceBlockId: 'blk_11111111_0',
              sourceOccurrence: -1,
            },
          ],
        },
      },
    });
    const result = parseLayout(raw, size);
    expect(result.status).toBe('invalid');
    expect(result.message).toContain('sourceOccurrence');
  });

  it('页序号按数字升序输出并可被重新解析', () => {
    const layout = createEmptyLayout(size);
    layout.slides['10'] = { mode: 'frozen' };
    layout.slides['2'] = { mode: 'frozen' };
    const text = serializeLayout(layout);
    expect(text.indexOf('"2"')).toBeLessThan(text.indexOf('"10"'));
    const parsed = parseLayout(text, size);
    expect(parsed.status).toBe('ok');
  });
});
