import { create } from 'zustand';
import { getVisibleSlideIndices, isSlideHidden, parseDeck, type ParsedDeck } from '@/core/markdown/parseDeck';
import {
  createEmptyLayout,
  parseLayout,
  serializeLayout,
  type LayoutStatus,
} from '@/core/patch/layout';
import { replaceImageReference } from '@/core/assets/references';
import { rebindLayout } from '@/core/layout/rebind';
import {
  deleteSlide as deleteSlideOp,
  deleteSlides as deleteSlidesOp,
  duplicateSlide as duplicateSlideOp,
  moveSlide as moveSlideOp,
  moveSlides as moveSlidesOp,
  remapLayoutSlides,
} from '@/core/markdown/pageOps';
import {
  createLayoutHistory,
  recordLayoutChange,
  redoLayoutChange,
  undoLayoutChange,
  type LayoutHistory,
} from '@/core/layout/layoutHistory';
import type { LayoutPatch, SlidePatch, SlideSize } from '@/core/model/types';
import * as projectService from '@/services/project';
import type { FileChangedPayload } from '@/services/project';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface BackupSnapshot {
  markdown: string;
  timestamp: number;
  path: string;
}

export interface ProjectInfo {
  /** Markdown 文件所在目录（用于解析相对图片路径） */
  dir: string;
  markdownFile: string;
  markdownPath: string;
  layoutFile: string;
  assetsDir: string;
  markdownMtimeMs: number;
  layoutMtimeMs: number | null;
}

interface DeckState {
  markdown: string;
  deck: ParsedDeck;
  slideSize: SlideSize;
  currentSlide: number;
  isPlaying: boolean;
  /** 当前页放映动画步骤：-1 表示尚未触发第一步动画 */
  playStep: number;

  /** 当前 layout.json 的校验结果与覆盖数据 */
  layout: LayoutPatch;
  layoutStatus: LayoutStatus;
  layoutMessage: string | null;
  layoutWritable: boolean;
  /** layout 是否有尚未落盘的改动 */
  layoutDirty: boolean;
  /** 幻灯片画布布局撤销/重做历史（最近 10 步） */
  layoutHistory: LayoutHistory;
  /** 一次连续画布手势开始前的布局快照；非 null 时期间修改不单独入栈 */
  layoutGestureBase: LayoutPatch | null;

  /** 当前打开的项目；null 表示示例模式 */
  project: ProjectInfo | null;
  /** 上次成功落盘的 md 内容，用于识别自身保存事件回响 */
  savedMarkdown: string;
  /** 上次已知的 layout.json 原文 */
  savedLayoutRaw: string | null;
  opening: boolean;
  saveState: SaveState;
  saveError: string | null;
  /** 自动保存失败后的自动重试次数（最多 3 次） */
  saveRetryCount: number;
  /** 保存失败时留在本地的备份快照，可用于恢复 */
  backup: BackupSnapshot | null;
  /** 本地 md 是否有尚未落盘的改动 */
  dirty: boolean;
  /** 检测到外部修改但本地有未保存改动，等待用户决定 */
  externalNotice: boolean;
  /** 项目级错误或提示 */
  notice: string | null;

  setMarkdown: (markdown: string) => void;
  /** 更新某一页的布局覆盖（坐标/自由元素），并自动落盘 layout.json */
  setSlidePatch: (slideIndex: number, patch: SlidePatch | undefined) => void;
  /** 更新某一页演讲者备注（不进入画布撤销历史与导出） */
  setSlideNotes: (slideIndex: number, notes: string) => void;
  /** 页面栏操作：拖拽排序 / 复制 / 删除，同步迁移 layout 与当前页 */
  moveSlide: (from: number, to: number) => void;
  /** 多选整组拖拽：插入到原始 insertBefore 页之前 */
  moveSlides: (indices: number[], insertBefore: number) => void;
  duplicateSlide: (index: number) => void;
  deleteSlide: (index: number) => void;
  deleteSlides: (indices: number[]) => void;
  /** 用保存失败时留下的备份快照还原 Markdown */
  restoreBackup: () => void;
  /** 把 Markdown 与布局元素中的某图片路径替换为新路径（资源重新链接） */
  replaceImageSource: (oldSrc: string, newSrc: string) => void;
  /** 开始/结束一次连续画布手势，用于把拖动/缩放合并为一步历史 */
  beginLayoutGesture: () => void;
  endLayoutGesture: () => void;
  undoLayout: () => void;
  redoLayout: () => void;
  selectSlide: (index: number) => void;
  nextSlide: () => void;
  prevSlide: () => void;
  setPlayStep: (step: number) => void;
  startPlaying: () => void;
  stopPlaying: () => void;

  openMarkdownFile: (filePath: string) => Promise<void>;
  flushSave: () => Promise<void>;
  handleFileChanged: (payload: FileChangedPayload) => Promise<void>;
  reloadFromDisk: () => Promise<void>;
  /** 强制刷新预览：无未保存改动时重新读取磁盘，否则重新解析内存中的 Markdown 与布局 */
  refreshPreview: () => Promise<void>;
  showNotice: (message: string) => void;
  dismissExternalNotice: () => void;
  dismissNotice: () => void;
}

const SAVE_DEBOUNCE_MS = 500;
const LAYOUT_SAVE_DEBOUNCE_MS = 300;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let activeSave: Promise<void> | null = null;
let layoutSaveTimer: ReturnType<typeof setTimeout> | null = null;
let activeLayoutSave: Promise<void> | null = null;
let saveRetryTimer: ReturnType<typeof setTimeout> | null = null;
let saveRetryAttempt = 0;
const MAX_SAVE_RETRIES = 3;
const SAVE_RETRY_BASE_MS = 2000;
const BACKUP_KEY_PREFIX = 'md-slides:backup:v1:';

function persistBackup(backup: BackupSnapshot): void {
  try {
    localStorage.setItem(`${BACKUP_KEY_PREFIX}${backup.path}`, JSON.stringify(backup));
  } catch {
    // 本地存储不可用时忽略备份写入
  }
}

function loadBackup(path: string): BackupSnapshot | null {
  try {
    const raw = localStorage.getItem(`${BACKUP_KEY_PREFIX}${path}`);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<BackupSnapshot>;
    if (
      typeof data.markdown === 'string' &&
      typeof data.timestamp === 'number' &&
      typeof data.path === 'string'
    ) {
      return { markdown: data.markdown, timestamp: data.timestamp, path: data.path };
    }
  } catch {
    // 备份内容损坏时忽略
  }
  return null;
}

function clearRetryTimer(): void {
  if (saveRetryTimer) {
    clearTimeout(saveRetryTimer);
    saveRetryTimer = null;
  }
}

/** 保存失败后按递增间隔自动重试（最多 3 次） */
function scheduleSaveRetry(
  get: GetState,
  set: SetState,
  kind: 'markdown' | 'layout',
): void {
  if (saveRetryAttempt >= MAX_SAVE_RETRIES) return;
  saveRetryAttempt += 1;
  clearRetryTimer();
  const delay = SAVE_RETRY_BASE_MS * saveRetryAttempt;
  saveRetryTimer = setTimeout(() => {
    saveRetryTimer = null;
    if (kind === 'markdown') void persistMarkdown(get, set);
    else void persistLayout(get, set);
  }, delay);
}

type SetState = (partial: Partial<DeckState>) => void;
type GetState = () => DeckState;

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function slideSizeOf(deck: ParsedDeck): SlideSize {
  return deck.meta.aspect === '4:3' ? { w: 960, h: 720 } : { w: 1280, h: 720 };
}

/** 统计布局文件里的绑定项数量，用于刷新前后对比出清掉了多少失效数据 */
function countLayoutOverrides(layout: LayoutPatch): number {
  let total = 0;
  for (const patch of Object.values(layout.slides)) {
    total += Object.keys(patch.boxes ?? {}).length;
    total += (patch.hiddenBlocks ?? []).length;
    total += (patch.elements ?? []).length;
    total += Object.keys(patch.blockAnims ?? {}).length;
    total += (patch.animOrder ?? []).length;
  }
  return total;
}

/** 刷新反馈：说明重新识别了什么、修复了什么、冻结坐标是否保留 */
function resyncNotice(deck: ParsedDeck, removed: number, frozen: boolean): string {
  const blocks = deck.slides.reduce((total, slide) => total + slide.blocks.length, 0);
  const parts = [`已重新解析 Markdown，识别 ${blocks} 个内容块`];
  parts.push(removed > 0 ? `清理 ${removed} 项失效布局绑定` : '布局绑定无异常');
  if (frozen) parts.push('当前页冻结坐标保留');
  return parts.join('；');
}

function buildDeck(markdown: string): { deck: ParsedDeck; slideSize: SlideSize } {
  const deck = parseDeck(markdown);
  return { deck, slideSize: slideSizeOf(deck) };
}

/** 将最新 md 内容循环落盘，直到磁盘追上编辑器内容 */
async function runSaveLoop(get: GetState, set: SetState): Promise<void> {
  for (;;) {
    const state = get();
    const project = state.project;
    if (!project) return;
    const content = state.markdown;
    if (content === state.savedMarkdown) {
      if (state.saveState === 'saving') set({ saveState: 'saved' });
      return;
    }
    set({ saveState: 'saving', saveError: null });
    const mtime = await projectService.saveMarkdownFile(project.dir, project.markdownFile, content);
    const latest = get();
    if (latest.project?.dir !== project.dir) return;
    const clean = latest.markdown === content;
    if (clean) {
      saveRetryAttempt = 0;
      clearRetryTimer();
    }
    set({
      savedMarkdown: content,
      dirty: !clean,
      saveError: null,
      saveRetryCount: clean ? 0 : latest.saveRetryCount,
      backup: clean ? null : latest.backup,
      project: { ...latest.project, markdownMtimeMs: mtime },
      saveState: clean ? 'saved' : 'saving',
    });
    if (clean) return;
  }
}

async function persistMarkdown(get: GetState, set: SetState): Promise<void> {
  if (activeSave) {
    await activeSave.catch(() => undefined);
    if (get().project && get().markdown !== get().savedMarkdown) {
      await persistMarkdown(get, set);
    }
    return;
  }
  const task = runSaveLoop(get, set);
  activeSave = task;
  try {
    await task;
  } catch (error) {
    const latest = get();
    let backup = latest.backup;
    if (latest.project) {
      backup = {
        markdown: latest.markdown,
        timestamp: Date.now(),
        path: latest.project.markdownPath,
      };
      persistBackup(backup);
    }
    scheduleSaveRetry(get, set, 'markdown');
    set({
      saveState: 'error',
      saveError: toMessage(error),
      saveRetryCount: saveRetryAttempt,
      backup,
    });
  } finally {
    if (activeSave === task) activeSave = null;
  }
}

/** 将 layout 变更循环落盘，直到文件内容追上内存状态 */
async function runLayoutSaveLoop(get: GetState, set: SetState): Promise<void> {
  for (;;) {
    const state = get();
    const project = state.project;
    if (!project || !state.layoutWritable || !state.layoutDirty) {
      if (state.saveState === 'saving' && !state.dirty) set({ saveState: 'saved' });
      return;
    }
    const serialized = serializeLayout(state.layout);
    set({ saveState: 'saving', saveError: null });
    const mtime = await projectService.saveLayoutFile(project.dir, project.layoutFile, serialized);
    const latest = get();
    if (latest.project?.dir !== project.dir) return;
    const clean = serializeLayout(latest.layout) === serialized;
    if (clean) {
      saveRetryAttempt = 0;
      clearRetryTimer();
    }
    set({
      savedLayoutRaw: serialized,
      layoutDirty: !clean,
      layoutStatus: 'ok',
      layoutMessage: null,
      saveError: clean && !latest.dirty ? null : latest.saveError,
      saveRetryCount: clean && !latest.dirty ? 0 : latest.saveRetryCount,
      project: { ...latest.project, layoutMtimeMs: mtime },
      saveState: clean && !latest.dirty ? 'saved' : 'saving',
    });
    if (clean) return;
  }
}

async function persistLayout(get: GetState, set: SetState): Promise<void> {
  if (activeLayoutSave) {
    await activeLayoutSave.catch(() => undefined);
    if (get().layoutDirty && get().project && get().layoutWritable) {
      await persistLayout(get, set);
    }
    return;
  }
  const task = runLayoutSaveLoop(get, set);
  activeLayoutSave = task;
  try {
    await task;
  } catch (error) {
    scheduleSaveRetry(get, set, 'layout');
    set({
      saveState: 'error',
      saveError: `保存布局失败：${toMessage(error)}`,
      saveRetryCount: saveRetryAttempt,
    });
  } finally {
    if (activeLayoutSave === task) activeLayoutSave = null;
  }
}

function scheduleLayoutSave(get: GetState, set: SetState): void {
  if (layoutSaveTimer) clearTimeout(layoutSaveTimer);
  layoutSaveTimer = setTimeout(() => {
    layoutSaveTimer = null;
    void persistLayout(get, set);
  }, LAYOUT_SAVE_DEBOUNCE_MS);
}

/** 页面排序/复制/删除后同步 Markdown、页尺寸、layout 映射与当前页 */
function applySlideStructure(
  get: GetState,
  set: SetState,
  result: { markdown: string; sources: number[]; nextSlide: number },
): void {
  const state = get();
  const { deck, slideSize } = buildDeck(result.markdown);
  const nextLayout = remapLayoutSlides(state.layout, result.sources, slideSize);
  const hasProject = state.project !== null;
  const dirty = hasProject && result.markdown !== state.savedMarkdown;
  set({
    markdown: result.markdown,
    deck,
    slideSize,
    layout: nextLayout,
    currentSlide: Math.max(0, Math.min(result.nextSlide, Math.max(0, deck.slides.length - 1))),
    playStep: -1,
    layoutDirty: hasProject && state.layoutWritable ? true : state.layoutDirty,
    layoutHistory: createLayoutHistory(),
    layoutGestureBase: null,
    dirty,
    saveState: dirty ? 'idle' : state.saveState,
    saveError: dirty ? null : state.saveError,
  });
  if (!hasProject) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void persistMarkdown(get, set);
  }, SAVE_DEBOUNCE_MS);
  if (state.layoutWritable) scheduleLayoutSave(get, set);
}

const initial = buildDeck('');

export const useDeckStore = create<DeckState>((set, get) => ({
  markdown: '',
  deck: initial.deck,
  slideSize: initial.slideSize,
  currentSlide: 0,
  isPlaying: false,
  playStep: -1,

  layout: createEmptyLayout(initial.slideSize),
  layoutStatus: 'missing',
  layoutMessage: null,
  layoutWritable: true,
  layoutDirty: false,
  layoutHistory: createLayoutHistory(),
  layoutGestureBase: null,

  project: null,
  savedMarkdown: '',
  savedLayoutRaw: null,
  opening: false,
  saveState: 'idle',
  saveError: null,
  saveRetryCount: 0,
  backup: null,
  dirty: false,
  externalNotice: false,
  notice: null,

  setMarkdown: (markdown) => {
    const state = get();
    const { deck, slideSize } = buildDeck(markdown);
    // 内容改动会导致块 ID 变化，先把旧的冻结坐标按位置/类型重绑到新块
    const rebound = rebindLayout(state.layout, state.deck, deck);
    const hasProject = state.project !== null;
    const dirty = hasProject && markdown !== state.savedMarkdown;
    const layoutChanged =
      state.layout.slideSize.w !== slideSize.w || state.layout.slideSize.h !== slideSize.h;
    set({
      markdown,
      deck,
      slideSize,
      layout: layoutChanged ? { ...rebound.layout, slideSize } : rebound.layout,
      layoutDirty: state.layoutDirty || rebound.changed || layoutChanged,
      // Markdown 改动可能重绑块 ID，旧布局快照不再安全，清空画布历史
      layoutHistory: createLayoutHistory(),
      layoutGestureBase: null,
      currentSlide: Math.min(state.currentSlide, Math.max(0, deck.slides.length - 1)),
      dirty,
      saveState: dirty ? 'idle' : state.saveState,
      saveError: dirty ? null : state.saveError,
    });

    if (rebound.changed || layoutChanged) scheduleLayoutSave(get, set);

    const latest = get();
    if (latest.project && latest.markdown !== latest.savedMarkdown) {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveTimer = null;
        void persistMarkdown(get, set);
      }, SAVE_DEBOUNCE_MS);
    }
  },

  moveSlide: (from, to) => {
    const state = get();
    const result = moveSlideOp(state.markdown, from, to);
    if (result) applySlideStructure(get, set, result);
  },

  moveSlides: (indices, insertBefore) => {
    const state = get();
    const result = moveSlidesOp(state.markdown, indices, insertBefore);
    if (result) applySlideStructure(get, set, result);
  },

  duplicateSlide: (index) => {
    const state = get();
    const result = duplicateSlideOp(state.markdown, index);
    if (result) applySlideStructure(get, set, result);
  },

  deleteSlide: (index) => {
    const state = get();
    const result = deleteSlideOp(state.markdown, index);
    if (result) applySlideStructure(get, set, result);
  },

  deleteSlides: (indices) => {
    const state = get();
    const result = deleteSlidesOp(state.markdown, indices);
    if (result) applySlideStructure(get, set, result);
  },

  restoreBackup: () => {
    const state = get();
    if (!state.backup) return;
    state.setMarkdown(state.backup.markdown);
  },

  replaceImageSource: (oldSrc, newSrc) => {
    const state = get();
    if (!oldSrc || oldSrc === newSrc) return;
    let layoutChanged = false;
    const slides: LayoutPatch['slides'] = {};
    for (const [key, patch] of Object.entries(state.layout.slides)) {
      if (!patch.elements || patch.elements.length === 0) {
        slides[key] = patch;
        continue;
      }
      let changed = false;
      const elements = patch.elements.map((element) => {
        if (element.type === 'image' && element.src === oldSrc) {
          changed = true;
          return { ...element, src: newSrc };
        }
        return element;
      });
      if (changed) {
        layoutChanged = true;
        slides[key] = { ...patch, elements };
      } else {
        slides[key] = patch;
      }
    }
    if (layoutChanged) {
      set({
        layout: { ...state.layout, slides },
        layoutDirty: state.project && state.layoutWritable ? true : state.layoutDirty,
      });
    }
    const nextMarkdown = replaceImageReference(state.markdown, oldSrc, newSrc);
    if (nextMarkdown !== state.markdown) state.setMarkdown(nextMarkdown);
    if (layoutChanged) scheduleLayoutSave(get, set);
  },

  setSlidePatch: (slideIndex, patch) => {
    const state = get();
    if (!state.project || !state.layoutWritable) return;
    const key = String(slideIndex);
    const slides = { ...state.layout.slides };
    if (patch === undefined) delete slides[key];
    else slides[key] = patch;
    const updates: Partial<DeckState> = {
      layout: { ...state.layout, slides },
      layoutDirty: true,
    };
    if (state.layoutGestureBase === null) {
      updates.layoutHistory = recordLayoutChange(state.layoutHistory, state.layout);
    }
    set(updates);
    scheduleLayoutSave(get, set);
  },

  setSlideNotes: (slideIndex, notes) => {
    const state = get();
    if (!state.project || !state.layoutWritable) return;
    const key = String(slideIndex);
    const existing = state.layout.slides[key];
    const trimmed = notes.trim() ? notes : '';
    if (!existing && !trimmed) return;
    const next: SlidePatch = { ...(existing ?? { mode: 'frozen' }) };
    if (trimmed) next.notes = trimmed;
    else delete next.notes;
    const slides = { ...state.layout.slides };
    if (
      !next.notes &&
      !next.boxes &&
      !next.elements &&
      !next.blockAnims &&
      !next.hiddenBlocks?.length
    ) {
      delete slides[key];
    } else {
      slides[key] = next;
    }
    set({ layout: { ...state.layout, slides }, layoutDirty: true });
    scheduleLayoutSave(get, set);
  },

  beginLayoutGesture: () => {
    const state = get();
    if (!state.project || !state.layoutWritable) return;
    if (state.layoutGestureBase !== null) return;
    set({ layoutGestureBase: state.layout });
  },

  endLayoutGesture: () => {
    const state = get();
    const base = state.layoutGestureBase;
    if (!base) return;
    const changed = JSON.stringify(base) !== JSON.stringify(state.layout);
    const layoutHistory = changed
      ? recordLayoutChange(state.layoutHistory, base)
      : state.layoutHistory;
    set({ layoutGestureBase: null, layoutHistory });
  },

  undoLayout: () => {
    const state = get();
    if (!state.project || !state.layoutWritable || state.layoutGestureBase !== null) return;
    const step = undoLayoutChange(state.layoutHistory, state.layout);
    if (!step) return;
    set({
      layout: step.layout,
      layoutHistory: step.history,
      layoutDirty: true,
    });
    scheduleLayoutSave(get, set);
  },

  redoLayout: () => {
    const state = get();
    if (!state.project || !state.layoutWritable || state.layoutGestureBase !== null) return;
    const step = redoLayoutChange(state.layoutHistory, state.layout);
    if (!step) return;
    set({
      layout: step.layout,
      layoutHistory: step.history,
      layoutDirty: true,
    });
    scheduleLayoutSave(get, set);
  },

  selectSlide: (index) => {
    const total = get().deck.slides.length;
    set({ currentSlide: Math.max(0, Math.min(index, total - 1)), playStep: -1 });
  },

  nextSlide: () => {
    const { currentSlide, deck } = get();
    let index = currentSlide + 1;
    while (index < deck.slides.length && isSlideHidden(deck.meta, index)) index += 1;
    if (index < deck.slides.length) set({ currentSlide: index, playStep: -1 });
  },

  prevSlide: () => {
    const { currentSlide, deck } = get();
    let index = currentSlide - 1;
    while (index >= 0 && isSlideHidden(deck.meta, index)) index -= 1;
    if (index >= 0) set({ currentSlide: index, playStep: -1 });
  },

  setPlayStep: (step) => set({ playStep: step }),

  startPlaying: () => {
    const { deck, currentSlide } = get();
    const visible = getVisibleSlideIndices(deck);
    const start = visible.includes(currentSlide) ? currentSlide : (visible[0] ?? currentSlide);
    set({ isPlaying: true, playStep: -1, currentSlide: start });
  },
  stopPlaying: () => set({ isPlaying: false, playStep: -1 }),

  openMarkdownFile: async (filePath) => {
    set({ opening: true, notice: null });
    await get().flushSave();
    if (get().project && (get().dirty || (get().layoutDirty && get().layoutWritable))) {
      set({ opening: false, notice: '当前文件仍有未保存的修改且保存失败，已取消切换' });
      return;
    }
    try {
      // 校验并读取 md 文件，自动派生同名 layout.json 与 assets 目录
      const snap = await projectService.readProject(filePath);
      projectService.rememberMarkdownDirectory(snap.markdownPath);
      // 允许 md 所在目录（含同名 assets 子目录）通过 asset 协议访问
      await projectService.allowProjectAssets(snap.dir);
      const parsed = parseDeck(snap.markdown);
      const slideSize = slideSizeOf(parsed);
      const layoutResult = parseLayout(snap.layout, slideSize);

      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (layoutSaveTimer) {
        clearTimeout(layoutSaveTimer);
        layoutSaveTimer = null;
      }

      // 打开 md 时只读取，不主动创建伴随文件；缺失 layout 时保持流式排版
      clearRetryTimer();
      saveRetryAttempt = 0;
      set({
        backup: loadBackup(snap.markdownPath),
        saveRetryCount: 0,
        project: {
          dir: snap.dir,
          markdownFile: snap.markdownFile,
          markdownPath: snap.markdownPath,
          layoutFile: snap.layoutFile,
          assetsDir: snap.assetsDir,
          markdownMtimeMs: snap.markdownMtimeMs,
          layoutMtimeMs: snap.layoutMtimeMs,
        },
        markdown: snap.markdown,
        deck: parsed,
        slideSize,
        currentSlide: 0,
        layout: layoutResult.patch,
        layoutStatus: layoutResult.status,
        layoutMessage: layoutResult.message,
        layoutWritable: layoutResult.writable,
        layoutDirty: false,
        layoutHistory: createLayoutHistory(),
        layoutGestureBase: null,
        savedMarkdown: snap.markdown,
        savedLayoutRaw: snap.layout,
        dirty: false,
        saveState: 'saved',
        saveError: null,
        externalNotice: false,
        opening: false,
      });

      try {
        await projectService.startProjectWatch(snap.dir, [snap.markdownFile, snap.layoutFile]);
      } catch (error) {
        set({ notice: `文件监听启动失败：${toMessage(error)}` });
      }
    } catch (error) {
      set({ opening: false, notice: toMessage(error) });
    }
  },

  flushSave: async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (layoutSaveTimer) {
      clearTimeout(layoutSaveTimer);
      layoutSaveTimer = null;
    }
    clearRetryTimer();
    saveRetryAttempt = 0;
    await persistMarkdown(get, set);
    await persistLayout(get, set);
  },

  handleFileChanged: async (payload) => {
    const state = get();
    const project = state.project;
    if (!project) return;
    if (payload.file !== project.markdownFile && payload.file !== project.layoutFile) return;
    try {
      const snap = await projectService.readProject(project.markdownPath);
      const latest = get();
      if (latest.project?.dir !== project.dir) return;

      const updates: Partial<DeckState> = {};
      let contentChanged = false;
      updates.project = {
        ...latest.project,
        markdownMtimeMs: snap.markdownMtimeMs,
        layoutMtimeMs: snap.layoutMtimeMs,
      };
      let reboundChanged = false;

      if (snap.markdown !== latest.markdown) {
        if (snap.markdown === latest.savedMarkdown) {
          // 自身保存事件回响：只同步修改时间
        } else if (latest.markdown !== latest.savedMarkdown) {
          // 本地有未保存改动，提示用户决定是否重新加载
          updates.externalNotice = true;
        } else {
          const parsed = parseDeck(snap.markdown);
          const slideSize = slideSizeOf(parsed);
          const rebound = rebindLayout(latest.layout, latest.deck, parsed);
          updates.markdown = snap.markdown;
          updates.deck = parsed;
          updates.slideSize = slideSize;
          updates.layout = rebound.layout;
          updates.layoutDirty = latest.layoutDirty || rebound.changed;
          reboundChanged = rebound.changed;
          updates.savedMarkdown = snap.markdown;
          updates.dirty = false;
          updates.saveState = 'saved';
          updates.saveError = null;
          updates.externalNotice = false;
          updates.currentSlide = Math.min(
            latest.currentSlide,
            Math.max(0, parsed.slides.length - 1),
          );
          contentChanged = true;
        }
      }

      const effectiveSize = updates.slideSize ?? latest.slideSize;
      if (snap.layout === null) {
        if (latest.savedLayoutRaw !== null) {
          updates.layout = createEmptyLayout(effectiveSize);
          updates.layoutStatus = 'missing';
          updates.layoutMessage = null;
          updates.layoutWritable = true;
          updates.layoutDirty = false;
          updates.savedLayoutRaw = null;
          contentChanged = true;
        }
      } else if (snap.layout !== latest.savedLayoutRaw) {
        const layoutResult = parseLayout(snap.layout, effectiveSize);
        updates.layout = layoutResult.patch;
        updates.layoutStatus = layoutResult.status;
        updates.layoutMessage = layoutResult.message;
        updates.layoutWritable = layoutResult.writable;
        updates.layoutDirty = false;
        updates.savedLayoutRaw = snap.layout;
        contentChanged = true;
      }

      if (contentChanged) {
        updates.layoutHistory = createLayoutHistory();
        updates.layoutGestureBase = null;
      }
      set(updates);
      if (reboundChanged) scheduleLayoutSave(get, set);
    } catch (error) {
      set({ notice: `读取外部修改失败：${toMessage(error)}` });
    }
  },

  reloadFromDisk: async () => {
    const project = get().project;
    if (!project) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (layoutSaveTimer) {
      clearTimeout(layoutSaveTimer);
      layoutSaveTimer = null;
    }
    try {
      const snap = await projectService.readProject(project.markdownPath);
      const latest = get();
      const parsed = parseDeck(snap.markdown);
      const slideSize = slideSizeOf(parsed);
      const layoutResult = parseLayout(snap.layout, slideSize);
      const rebound = rebindLayout(layoutResult.patch, latest.deck, parsed);
      clearRetryTimer();
      saveRetryAttempt = 0;
      set({
        backup: loadBackup(snap.markdownPath),
        saveRetryCount: 0,
        project: {
          ...project,
          markdownMtimeMs: snap.markdownMtimeMs,
          layoutMtimeMs: snap.layoutMtimeMs,
        },
        markdown: snap.markdown,
        deck: parsed,
        slideSize,
        currentSlide: Math.min(latest.currentSlide, Math.max(0, parsed.slides.length - 1)),
        layout: rebound.layout,
        layoutStatus: layoutResult.status,
        layoutMessage: layoutResult.message,
        layoutWritable: layoutResult.writable,
        layoutDirty: rebound.changed,
        layoutHistory: createLayoutHistory(),
        layoutGestureBase: null,
        savedMarkdown: snap.markdown,
        savedLayoutRaw: snap.layout,
        dirty: false,
        saveState: 'saved',
        saveError: null,
        externalNotice: false,
      });
      if (rebound.changed) scheduleLayoutSave(get, set);
    } catch (error) {
      set({ notice: `重新加载失败：${toMessage(error)}` });
    }
  },

  refreshPreview: async () => {
    const state = get();
    const before = countLayoutOverrides(state.layout);
    // 刷新 = 重新识别 Markdown 元素 + 修复布局绑定，不是强制回到流式排版：
    // 1) 重新 parseDeck，修正链接、引用块、表格等类型识别错误
    // 2) rebindLayout 按元素类型/位置重绑，清掉 json 里失效的 boxes / 隐藏块 / 动画目标
    // 3) 保留仍有效的冻结坐标，重建舞台 DOM 让新的可拖动目标（按类型）立即生效
    if (state.project && !state.dirty && !(state.layoutDirty && state.layoutWritable)) {
      await get().reloadFromDisk();
      const latest = get();
      const frozen = Boolean(latest.layout.slides[String(latest.currentSlide)]?.boxes);
      set({ notice: resyncNotice(latest.deck, before - countLayoutOverrides(latest.layout), frozen) });
      return;
    }
    const { deck, slideSize } = buildDeck(state.markdown);
    const rebound = rebindLayout(state.layout, state.deck, deck);
    const frozen = Boolean(rebound.layout.slides[String(state.currentSlide)]?.boxes);
    set({
      deck,
      slideSize,
      layout: { ...rebound.layout, slideSize },
      currentSlide: Math.min(state.currentSlide, Math.max(0, deck.slides.length - 1)),
      notice: resyncNotice(deck, before - countLayoutOverrides(rebound.layout), frozen),
    });
    if (rebound.changed) scheduleLayoutSave(get, set);
  },

  showNotice: (message) => set({ notice: message }),
  dismissExternalNotice: () => set({ externalNotice: false }),
  dismissNotice: () => set({ notice: null }),
}));
