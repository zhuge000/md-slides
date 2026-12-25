import { describe, expect, it } from 'vitest';
import {
  createLayoutHistory,
  recordLayoutChange,
  redoLayoutChange,
  undoLayoutChange,
} from './layoutHistory';
import type { LayoutPatch } from '@/core/model/types';

function layoutWithX(x: number): LayoutPatch {
  return {
    version: 1,
    slideSize: { w: 1280, h: 720 },
    slides: {
      '0': {
        mode: 'frozen',
        boxes: { blk_1: { x, y: 10, w: 100, h: 50 } },
      },
    },
  };
}

describe('layoutHistory', () => {
  it('撤销与重做往返恢复布局', () => {
    const s0 = layoutWithX(0);
    const s1 = layoutWithX(10);
    const s2 = layoutWithX(20);

    let history = createLayoutHistory();
    history = recordLayoutChange(history, s0);
    history = recordLayoutChange(history, s1);

    const undone = undoLayoutChange(history, s2);
    expect(undone?.layout).toEqual(s1);
    const undone2 = undoLayoutChange(undone!.history, undone!.layout);
    expect(undone2?.layout).toEqual(s0);
    expect(undoLayoutChange(undone2!.history, undone2!.layout)).toBeNull();

    const redone = redoLayoutChange(undone2!.history, undone2!.layout);
    expect(redone?.layout).toEqual(s1);
    const redone2 = redoLayoutChange(redone!.history, redone!.layout);
    expect(redone2?.layout).toEqual(s2);
    expect(redoLayoutChange(redone2!.history, redone2!.layout)).toBeNull();
  });

  it('新修改会清空 redo 栈', () => {
    const s0 = layoutWithX(0);
    const s1 = layoutWithX(10);
    let history = recordLayoutChange(createLayoutHistory(), s0);
    const undone = undoLayoutChange(history, s1)!;
    history = undone.history;
    expect(history.future).toHaveLength(1);

    const fresh = recordLayoutChange(history, layoutWithX(5));
    expect(fresh.future).toHaveLength(0);
    expect(fresh.past).toHaveLength(1);
  });

  it('最多保留最近 10 步', () => {
    let history = createLayoutHistory();
    for (let i = 0; i < 15; i += 1) {
      history = recordLayoutChange(history, layoutWithX(i));
    }
    expect(history.past).toHaveLength(10);
    expect(history.past[0].slides['0'].boxes?.blk_1.x).toBe(5);
    expect(history.past[9].slides['0'].boxes?.blk_1.x).toBe(14);
  });

  it('快照与当前布局隔离，后续修改不会污染历史', () => {
    const current = layoutWithX(100);
    const history = recordLayoutChange(createLayoutHistory(), current);
    current.slides['0'].boxes!.blk_1.x = 999;
    const undone = undoLayoutChange(history, layoutWithX(200))!;
    expect(undone.layout.slides['0'].boxes?.blk_1.x).toBe(100);
  });
});
