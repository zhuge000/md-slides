/**
 * 幻灯片预览画布布局的撤销/重做栈（最多最近 10 步）。
 * 快照保存完整 LayoutPatch 副本；只由 layout 修改触发，不影响 Markdown 文本历史。
 */
import type { LayoutPatch } from '@/core/model/types';

export const LAYOUT_HISTORY_LIMIT = 10;

export interface LayoutHistory {
  past: LayoutPatch[];
  future: LayoutPatch[];
}

export function createLayoutHistory(): LayoutHistory {
  return { past: [], future: [] };
}

export function cloneLayoutPatch(layout: LayoutPatch): LayoutPatch {
  return JSON.parse(JSON.stringify(layout)) as LayoutPatch;
}

function trim<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  return items.slice(items.length - limit);
}

/** 记录一次新的布局修改：把修改前快照压入 past，并清空 redo 栈 */
export function recordLayoutChange(
  history: LayoutHistory,
  previous: LayoutPatch,
  limit = LAYOUT_HISTORY_LIMIT,
): LayoutHistory {
  return {
    past: trim([...history.past, cloneLayoutPatch(previous)], limit),
    future: [],
  };
}

export interface LayoutHistoryStep {
  history: LayoutHistory;
  layout: LayoutPatch;
}

/** 撤销一步；没有可撤销内容时返回 null */
export function undoLayoutChange(
  history: LayoutHistory,
  current: LayoutPatch,
  limit = LAYOUT_HISTORY_LIMIT,
): LayoutHistoryStep | null {
  if (history.past.length === 0) return null;
  const layout = cloneLayoutPatch(history.past[history.past.length - 1]);
  return {
    layout,
    history: {
      past: history.past.slice(0, -1),
      future: trim([...history.future, cloneLayoutPatch(current)], limit),
    },
  };
}

/** 重做一步；没有可重做内容时返回 null */
export function redoLayoutChange(
  history: LayoutHistory,
  current: LayoutPatch,
  limit = LAYOUT_HISTORY_LIMIT,
): LayoutHistoryStep | null {
  if (history.future.length === 0) return null;
  const layout = cloneLayoutPatch(history.future[history.future.length - 1]);
  return {
    layout,
    history: {
      past: trim([...history.past, cloneLayoutPatch(current)], limit),
      future: history.future.slice(0, -1),
    },
  };
}
