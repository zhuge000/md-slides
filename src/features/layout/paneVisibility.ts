/** MD 编辑区与幻灯片预览区的折叠状态机：至少保留一个窗口，单窗时点击手柄即恢复双窗 */

export interface PaneVisibility {
  editorOpen: boolean;
  previewOpen: boolean;
}

const BOTH: PaneVisibility = { editorOpen: true, previewOpen: true };
const PREVIEW_ONLY: PaneVisibility = { editorOpen: false, previewOpen: true };
const EDITOR_ONLY: PaneVisibility = { editorOpen: true, previewOpen: false };

/** 点击手柄左侧 < ：双窗时收起 MD；预览已收起时恢复双窗 */
export function toggleLeftPaneHandle(state: PaneVisibility): PaneVisibility {
  return state.previewOpen ? PREVIEW_ONLY : BOTH;
}

/** 点击手柄右侧 > ：双窗时收起预览；MD 已收起时恢复双窗 */
export function toggleRightPaneHandle(state: PaneVisibility): PaneVisibility {
  return state.editorOpen ? EDITOR_ONLY : BOTH;
}

/** <|> 手柄中左右箭头的可见性：双窗显示两个，单窗只保留恢复双窗的那个 */
export function visiblePaneToggles(state: PaneVisibility): { left: boolean; right: boolean } {
  return {
    left: state.editorOpen || !state.previewOpen,
    right: state.previewOpen || !state.editorOpen,
  };
}
