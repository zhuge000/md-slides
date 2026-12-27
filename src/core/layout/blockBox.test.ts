import { describe, expect, it } from 'vitest';
import {
  buildFrozenBoxes,
  isBoxInsideCanvas,
  resolveFrozenBoxes,
  updateBlockBox,
} from './blockBox';

describe('blockBox', () => {
  it('buildFrozenBoxes 固化所有实测块并保留已有样式', () => {
    const boxes = buildFrozenBoxes(
      ['title', 'table'],
      {
        title: { x: 64.4, y: 48.6, w: 600.2, h: 80.4 },
        table: { x: 120.2, y: 200.7, w: 500.6, h: 180.1 },
      },
      { title: { x: 0, y: 0, w: 1, h: 1, style: { fontSize: 40, color: '#111827' } } },
    );

    expect(boxes.title).toEqual({
      x: 64,
      y: 49,
      w: 600,
      h: 80,
      style: { fontSize: 40, color: '#111827' },
    });
    expect(boxes.table).toEqual({ x: 120, y: 201, w: 501, h: 180 });
  });

  it('buildFrozenBoxes 跳过缺失或非有限的测量值', () => {
    const boxes = buildFrozenBoxes(
      ['a', 'b', 'c'],
      {
        a: { x: 10, y: 20, w: 100, h: 50 },
        b: { x: Number.NaN, y: 0, w: 10, h: 10 },
      },
      { c: { x: 5, y: 6, w: 30, h: 40 } },
    );

    expect(boxes.a).toEqual({ x: 10, y: 20, w: 100, h: 50 });
    expect(boxes.b).toBeUndefined();
    expect(boxes.c).toEqual({ x: 5, y: 6, w: 30, h: 40 });
  });

  it('buildFrozenBoxes 清理 Markdown 修改后失效的孤儿块坐标', () => {
    const boxes = buildFrozenBoxes(
      ['heading', 'new_para', 'mermaid'],
      {
        heading: { x: 80, y: 64, w: 1120, h: 57 },
        old_para: { x: 80, y: 143, w: 1120, h: 214 },
        mermaid: { x: 80, y: 379, w: 554, h: 226 },
      },
      {},
    );
    expect(boxes.heading).toBeDefined();
    expect(boxes.old_para).toBeUndefined();
    expect(boxes.mermaid).toBeDefined();
  });

  it('同页新增冻结块时保留已有其他块坐标，只清理不存在的孤儿块', () => {
    const existing = {
      video: { x: 505, y: 282, w: 480, h: 270 },
      quote: { x: 80, y: 560, w: 1120, h: 90, style: { fontSize: 20 } },
    };
    const boxes = buildFrozenBoxes(
      ['heading', 'video', 'video2', 'quote'],
      {
        heading: { x: 80, y: 64, w: 1120, h: 57 },
        video2: { x: 20, y: 282, w: 460, h: 270 },
        quote: { x: 80, y: 560, w: 1120, h: 90 },
      },
      { ...existing, stale: { x: 1, y: 1, w: 10, h: 10 } },
    );
    expect(boxes.video).toEqual(existing.video);
    expect(boxes.quote).toEqual(existing.quote);
    expect(boxes.video2).toEqual({ x: 20, y: 282, w: 460, h: 270 });
    expect(boxes.stale).toBeUndefined();
  });

  it('resolveFrozenBoxes 只保留浮动元素坐标，文字块恢复 Markdown 流式排版', () => {
    const patch = {
      mode: 'frozen' as const,
      boxes: {
        heading: { x: 80, y: 64, w: 1120, h: 57 },
        paragraph: { x: 80, y: 143, w: 1120, h: 95 },
        mermaid: { x: 80, y: 379, w: 554, h: 226 },
        video: { x: 863, y: 286, w: 480, h: 270 },
      },
    };
    const blocks = [
      { id: 'heading', type: 'heading' },
      { id: 'paragraph', type: 'paragraph' },
      { id: 'mermaid', type: 'mermaid' },
      { id: 'video', type: 'paragraph', source: '<video src="a.mp4"></video>' },
      { id: 'new_para', type: 'paragraph' },
    ];
    const expected = { mermaid: patch.boxes.mermaid, video: patch.boxes.video };
    expect(resolveFrozenBoxes(blocks, patch)).toEqual(expected);
    // 旧版整页冻结只留下文字块坐标时，整页退回自动排版
    expect(resolveFrozenBoxes(blocks.slice(0, 2), patch)).toBeUndefined();
    expect(resolveFrozenBoxes(blocks, undefined)).toBeUndefined();
  });

  it('resolveFrozenBoxes 保留画布外坐标，新增无坐标的块不影响已冻结块', () => {
    const offscreenPatch = {
      mode: 'frozen' as const,
      boxes: {
        table: { x: 80, y: 64, w: 1120, h: 57 },
        quote: { x: 354, y: -200, w: 699, h: 263 },
        clip: { x: 1300, y: 700, w: 480, h: 273 },
      },
    };
    const size = { w: 1280, h: 720 };
    const blocks = [
      { id: 'table', type: 'table' },
      { id: 'quote', type: 'blockquote' },
      { id: 'clip', type: 'code' },
    ];
    const resolved = resolveFrozenBoxes(blocks, offscreenPatch, size);
    expect(resolved).toEqual(offscreenPatch.boxes);
    expect(isBoxInsideCanvas(resolved!.clip, size)).toBe(false);
    expect(resolved!.clip.x).toBe(1300);

    expect(
      resolveFrozenBoxes([...blocks, { id: 'new_para', type: 'paragraph' }], offscreenPatch, size),
    ).toEqual(offscreenPatch.boxes);
  });

  it('冻结与拖拽不限制画布外坐标，可任意停放', () => {
    const size = { w: 1280, h: 720 };
    const boxes = buildFrozenBoxes(
      ['title', 'clip'],
      { title: { x: 80, y: 64, w: 1120, h: 57 }, clip: { x: 80, y: 1173, w: 480, h: 273 } },
    );
    expect(boxes.clip.y).toBe(1173);
    expect(isBoxInsideCanvas(boxes.clip, size)).toBe(false);

    const patch = updateBlockBox(undefined, 'clip', { x: 80, y: 900, w: 480, h: 270 }, 12);
    expect(patch.boxes!.clip.y).toBe(900);
    const far = updateBlockBox(undefined, 'clip', { x: -9000, y: -9000, w: 480, h: 270 }, 12);
    expect(far.boxes!.clip.x).toBe(-9000);
    expect(far.boxes!.clip.y).toBe(-9000);
  });

  it('updateBlockBox 仅更新目标块并保留其他块与样式', () => {
    const patch = updateBlockBox(
      {
        mode: 'frozen',
        boxes: {
          title: { x: 20, y: 20, w: 300, h: 60 },
          table: { x: 100, y: 100, w: 400, h: 200, style: { fontSize: 22 } },
        },
        elements: [{ id: 'el1', type: 'shape', shape: 'rect', x: 0, y: 0, w: 10, h: 10, fill: 'none', z: 1 }],
      },
      'table',
      { x: 110.6, y: 120.2, w: 380.4, h: 5 },
    );

    expect(patch.mode).toBe('frozen');
    expect(patch.boxes?.title).toEqual({ x: 20, y: 20, w: 300, h: 60 });
    expect(patch.boxes?.table).toEqual({
      x: 111,
      y: 120,
      w: 380,
      h: 12,
      style: { fontSize: 22 },
    });
    expect(patch.elements).toHaveLength(1);
  });

  it('updateBlockBox 在无现有 patch 时创建 frozen boxes', () => {
    const patch = updateBlockBox(undefined, 'table', { x: 0, y: 0, w: 100, h: 80 });
    expect(patch).toEqual({
      mode: 'frozen',
      boxes: { table: { x: 0, y: 0, w: 100, h: 80 } },
    });
  });
});
