import { describe, expect, it } from 'vitest';
import { scaleSceneItem } from './sceneScale';
import type { SceneItem } from './scene';

describe('sceneScale', () => {
  it('缩放文本项的坐标、字号、边距与线宽', () => {
    const item: SceneItem = {
      kind: 'text',
      x: 100,
      y: 200,
      w: 400,
      h: 80,
      fontSize: 30,
      color: '1F2937',
      margin: 10,
      line: { color: '000000', width: 2, dash: 'solid' },
      paragraphs: [
        {
          fontSize: 28,
          runs: [{ text: 'hello', fontSize: 26 }],
        },
      ],
    };
    const scaled = scaleSceneItem(item, 0.8);
    expect(scaled).toMatchObject({
      x: 80,
      y: 160,
      w: 320,
      h: 64,
      fontSize: 24,
      margin: 8,
      line: { width: 1.6 },
    });
    if (scaled.kind === 'text') {
      expect(scaled.paragraphs[0].fontSize).toBeCloseTo(22.4, 5);
      expect(scaled.paragraphs[0].runs[0].fontSize).toBeCloseTo(20.8, 5);
    }
  });

  it('缩放表格的列宽行高与单元格字号', () => {
    const item: SceneItem = {
      kind: 'table',
      x: 10,
      y: 20,
      w: 200,
      h: 100,
      fontSize: 20,
      color: '1F2937',
      borderColor: 'D1D5DB',
      colW: [100, 100],
      rowH: [50, 50],
      rows: [[{ text: 'a', fontSize: 18 }]],
    };
    const scaled = scaleSceneItem(item, 0.9);
    expect(scaled).toMatchObject({
      x: 9,
      y: 18,
      w: 180,
      h: 90,
      fontSize: 18,
      colW: [90, 90],
      rowH: [45, 45],
      rows: [[{ fontSize: 16.2 }]],
    });
  });

  it('缩放图片、形状与线条并保留旋转角度', () => {
    const image = scaleSceneItem(
      { kind: 'image', x: 10, y: 20, w: 100, h: 50, data: 'data:image/png;base64,x', rotation: 15 },
      0.5,
    );
    expect(image).toMatchObject({ x: 5, y: 10, w: 50, h: 25, rotation: 15 });

    const shape = scaleSceneItem(
      {
        kind: 'shape',
        shape: 'roundRect',
        x: 40,
        y: 60,
        w: 100,
        h: 80,
        radius: 12,
        stroke: { color: '000000', width: 4, dash: 'solid' },
      },
      0.5,
    );
    expect(shape).toMatchObject({
      x: 20,
      y: 30,
      w: 50,
      h: 40,
      radius: 6,
      stroke: { width: 2 },
    });

    const line = scaleSceneItem(
      {
        kind: 'line',
        from: [10, 20],
        to: [110, 220],
        stroke: { color: '000000', width: 3, dash: 'dashed' },
      },
      0.5,
    );
    expect(line).toMatchObject({
      from: [5, 10],
      to: [55, 110],
      stroke: { width: 1.5 },
    });
  });

  it('scale=1 时原样返回', () => {
    const item: SceneItem = {
      kind: 'image',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      data: 'x',
    };
    expect(scaleSceneItem(item, 1)).toBe(item);
  });
});
