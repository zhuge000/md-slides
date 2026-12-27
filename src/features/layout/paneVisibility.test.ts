import { describe, expect, it } from 'vitest';
import {
  toggleLeftPaneHandle,
  toggleRightPaneHandle,
  visiblePaneToggles,
  type PaneVisibility,
} from './paneVisibility';

const BOTH: PaneVisibility = { editorOpen: true, previewOpen: true };
const PREVIEW_ONLY: PaneVisibility = { editorOpen: false, previewOpen: true };
const EDITOR_ONLY: PaneVisibility = { editorOpen: true, previewOpen: false };

describe('MD / 预览分栏折叠状态机', () => {
  it('双窗时左侧 < 收起 MD，只剩右侧 >，点击后恢复双窗', () => {
    const collapsed = toggleLeftPaneHandle(BOTH);
    expect(collapsed).toEqual(PREVIEW_ONLY);
    expect(visiblePaneToggles(collapsed)).toEqual({ left: false, right: true });
    expect(toggleRightPaneHandle(collapsed)).toEqual(BOTH);
  });

  it('双窗时右侧 > 收起预览，只剩左侧 <，点击后恢复双窗', () => {
    const collapsed = toggleRightPaneHandle(BOTH);
    expect(collapsed).toEqual(EDITOR_ONLY);
    expect(visiblePaneToggles(collapsed)).toEqual({ left: true, right: false });
    expect(toggleLeftPaneHandle(collapsed)).toEqual(BOTH);
  });

  it('任意状态都不会两窗同时收起', () => {
    for (const state of [BOTH, PREVIEW_ONLY, EDITOR_ONLY]) {
      for (const next of [toggleLeftPaneHandle(state), toggleRightPaneHandle(state)]) {
        expect(next.editorOpen || next.previewOpen).toBe(true);
      }
    }
  });

  it('双窗时 <|> 两侧按钮都可见', () => {
    expect(visiblePaneToggles(BOTH)).toEqual({ left: true, right: true });
  });
});
