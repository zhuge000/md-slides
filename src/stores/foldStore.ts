/**
 * MD 窗口与页面窗口共享的章节/页面折叠状态。
 */
import { create } from 'zustand';

const LINK_STORAGE_KEY = 'md-slides:fold-link-with-editor';

function readLinkSetting(): boolean {
  try {
    return localStorage.getItem(LINK_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

function toggleIndex(list: number[], index: number): number[] {
  return list.includes(index) ? list.filter((value) => value !== index) : [...list, index].sort((a, b) => a - b);
}

function sameList(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export interface FoldState {
  /** MD 窗口折叠的章节序号（0-based） */
  collapsedChapters: number[];
  /** MD 窗口折叠的页面序号（0-based） */
  collapsedPages: number[];
  /** Galaxy 独立折叠的章节序号（联动关闭时使用） */
  galaxyCollapsedChapters: number[];
  /** Galaxy 章节折叠是否与 MD 窗口联动 */
  linkWithEditor: boolean;
  toggleChapter: (index: number) => void;
  togglePage: (index: number) => void;
  setCollapsed: (chapters: number[], pages: number[]) => void;
  toggleGalaxyChapter: (index: number) => void;
  setLinkWithEditor: (linked: boolean) => void;
  resetFolds: () => void;
}

export const useFoldStore = create<FoldState>((set) => ({
  collapsedChapters: [],
  collapsedPages: [],
  galaxyCollapsedChapters: [],
  linkWithEditor: readLinkSetting(),

  toggleChapter: (index) =>
    set((state) => ({ collapsedChapters: toggleIndex(state.collapsedChapters, index) })),

  togglePage: (index) =>
    set((state) => ({ collapsedPages: toggleIndex(state.collapsedPages, index) })),

  setCollapsed: (chapters, pages) =>
    set((state) =>
      sameList(state.collapsedChapters, chapters) && sameList(state.collapsedPages, pages)
        ? state
        : { collapsedChapters: chapters, collapsedPages: pages },
    ),

  toggleGalaxyChapter: (index) =>
    set((state) =>
      state.linkWithEditor
        ? { collapsedChapters: toggleIndex(state.collapsedChapters, index) }
        : { galaxyCollapsedChapters: toggleIndex(state.galaxyCollapsedChapters, index) },
    ),

  setLinkWithEditor: (linked) => {
    try {
      localStorage.setItem(LINK_STORAGE_KEY, linked ? '1' : '0');
    } catch {
      // 忽略存储异常
    }
    set({ linkWithEditor: linked });
  },

  resetFolds: () =>
    set({ collapsedChapters: [], collapsedPages: [], galaxyCollapsedChapters: [] }),
}));
