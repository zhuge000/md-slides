/**
 * Markdown 编辑器自己的撤销/重做历史（最多保留最近 10 步）。
 * 独立于 CodeMirror 默认的 100 步历史，便于把界面按钮、快捷键和步数上限统一控制。
 */

export const EDITOR_HISTORY_LIMIT = 10;

export interface EditorSnapshot {
  doc: string;
  anchor: number;
  head: number;
}

export interface EditorHistory {
  past: EditorSnapshot[];
  future: EditorSnapshot[];
}

export function createEditorHistory(): EditorHistory {
  return { past: [], future: [] };
}

function sameSnapshot(a: EditorSnapshot, b: EditorSnapshot): boolean {
  return a.doc === b.doc && a.anchor === b.anchor && a.head === b.head;
}

function trimBranch(branch: EditorSnapshot[]): void {
  if (branch.length > EDITOR_HISTORY_LIMIT) {
    branch.splice(0, branch.length - EDITOR_HISTORY_LIMIT);
  }
}

/** 记录一次新编辑前的快照，并清空重做分支 */
export function recordEditorSnapshot(history: EditorHistory, snapshot: EditorSnapshot): void {
  const last = history.past[history.past.length - 1];
  if (!last || !sameSnapshot(last, snapshot)) {
    history.past.push(snapshot);
    trimBranch(history.past);
  }
  history.future = [];
}

/** 退回到上一步快照，返回要恢复的快照；没有可撤销步骤时返回 null */
export function undoEditorHistory(
  history: EditorHistory,
  current: EditorSnapshot,
): EditorSnapshot | null {
  const target = history.past.pop();
  if (!target) return null;
  history.future.push(current);
  trimBranch(history.future);
  return target;
}

/** 重做到下一步快照，返回要恢复的快照；没有可重做步骤时返回 null */
export function redoEditorHistory(
  history: EditorHistory,
  current: EditorSnapshot,
): EditorSnapshot | null {
  const target = history.future.pop();
  if (!target) return null;
  history.past.push(current);
  trimBranch(history.past);
  return target;
}
