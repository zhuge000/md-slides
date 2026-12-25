import { describe, expect, it } from 'vitest';
import {
  EDITOR_HISTORY_LIMIT,
  createEditorHistory,
  recordEditorSnapshot,
  redoEditorHistory,
  undoEditorHistory,
  type EditorSnapshot,
} from './editorHistory';

function snapshot(doc: string, anchor = 0, head = 0): EditorSnapshot {
  return { doc, anchor, head };
}

describe('editorHistory', () => {
  it('最多记录最近 10 步并可逐步撤销/重做', () => {
    const history = createEditorHistory();
    for (let step = 0; step <= 12; step += 1) {
      recordEditorSnapshot(history, snapshot(`v${step}`));
    }
    expect(history.past).toHaveLength(EDITOR_HISTORY_LIMIT);
    expect(history.past[0].doc).toBe('v3');
    expect(history.past[history.past.length - 1].doc).toBe('v12');

    let current = snapshot('v13');
    const undone: string[] = [];
    for (let step = 0; step < EDITOR_HISTORY_LIMIT; step += 1) {
      const target = undoEditorHistory(history, current);
      expect(target).not.toBeNull();
      current = target!;
      undone.push(current.doc);
    }
    expect(undone).toEqual(['v12', 'v11', 'v10', 'v9', 'v8', 'v7', 'v6', 'v5', 'v4', 'v3']);
    expect(undoEditorHistory(history, current)).toBeNull();

    const redone: string[] = [];
    for (let step = 0; step < EDITOR_HISTORY_LIMIT; step += 1) {
      const target = redoEditorHistory(history, current);
      expect(target).not.toBeNull();
      current = target!;
      redone.push(current.doc);
    }
    expect(redone[0]).toBe('v4');
    expect(redone[redone.length - 1]).toBe('v13');
    expect(redoEditorHistory(history, current)).toBeNull();
  });

  it('撤销后再编辑会清空重做分支', () => {
    const history = createEditorHistory();
    recordEditorSnapshot(history, snapshot('a'));
    recordEditorSnapshot(history, snapshot('b'));
    const target = undoEditorHistory(history, snapshot('c'));
    expect(target?.doc).toBe('b');
    expect(history.future.map((item) => item.doc)).toEqual(['c']);

    recordEditorSnapshot(history, snapshot('b2'));
    expect(history.future).toHaveLength(0);
    expect(history.past.map((item) => item.doc)).toEqual(['a', 'b2']);
  });

  it('相同快照不会重复入栈', () => {
    const history = createEditorHistory();
    recordEditorSnapshot(history, snapshot('same'));
    recordEditorSnapshot(history, snapshot('same'));
    expect(history.past).toHaveLength(1);
  });
});
