import { useEffect, useMemo, useRef, useState } from 'react';
import { basicSetup } from 'codemirror';
import { foldEffect, foldState, unfoldEffect } from '@codemirror/language';
import { Compartment, EditorSelection, EditorState, Prec, Transaction, type Text } from '@codemirror/state';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { computeDeckFoldRanges, type FoldRange } from '@/core/markdown/foldRanges';
import { IconButton, type IconName } from '@/components/Icon';
import { useI18n } from '@/i18n';
import { classifyMediaFile, getClipboardMediaFile, type PasteMediaKind } from '@/hooks/clipboardImage';
import { clipboardToMarkdownTable } from './clipboardTable';
import {
  EDITOR_HISTORY_LIMIT,
  createEditorHistory,
  recordEditorSnapshot,
  redoEditorHistory,
  undoEditorHistory,
  type EditorHistory,
  type EditorSnapshot,
} from './editorHistory';
import { useDisplaySettings } from './displaySettings';
import { createLivePreviewExtension } from './livePreview';
import { darkEditorTheme } from './darkTheme';
import { findMatches } from './search';
import {
  applyInlineStyle,
  insertCodeBlock,
  insertMarkdownLink,
  setHeadingLevel,
  toggleLineBlock,
  toggleMarkdownFormat,
  type FormatAction,
  type HeadingLevel,
  type LineBlockKind,
  type MarkdownFormatKind,
} from './markdownFormat';

export interface EditorNavigation {
  offset: number;
  /** 可选选区终点：提供时会选中 [offset, end] 范围 */
  end?: number;
  requestId: number;
}

type EditorMode = 'edit' | 'preview';

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** 编辑器光标移动时上报位置，用于联动左侧页面栏 */
  onCursorOffsetChange?: (offset: number) => void;
  /** 源码滚动时上报视口顶部所在偏移，用于同步预览页 */
  onViewportOffsetChange?: (offset: number) => void;
  /** 页面栏/翻页触发：把编辑器滚动到指定偏移 */
  navigation?: EditorNavigation | null;
  /** 粘贴/拖入图片或视频：保存到项目 assets 后返回相对路径 */
  onPasteAsset?: (file: File, kind: PasteMediaKind) => Promise<string | null>;
  /** 图片相对路径解析器，用于自动预览模式显示图片 */
  resolveImageSrc?: (src: string) => string;
  /** 应用明暗主题，决定源码语法高亮配色 */
  appTheme?: 'light' | 'dark';
  /** 已折叠的章节序号（0-based，与 parseDeck().chapters 对应） */
  collapsedChapters?: number[];
  /** 已折叠的页面序号（0-based） */
  collapsedPages?: number[];
  /** 用户通过折叠槽或快捷键改变折叠状态时回传 */
  onFoldChange?: (chapters: number[], pages: number[]) => void;
}

const MODE_STORAGE_KEY = 'md-slides:editor-mode';

const TEXT_COLORS = [
  { nameKey: 'editor.colorName.dark', value: '#1f2937' },
  { nameKey: 'editor.colorName.red', value: '#e8463a' },
  { nameKey: 'editor.colorName.orange', value: '#d97706' },
  { nameKey: 'editor.colorName.green', value: '#059669' },
  { nameKey: 'editor.colorName.blue', value: '#2563eb' },
  { nameKey: 'editor.colorName.purple', value: '#7c3aed' },
  { nameKey: 'editor.colorName.gray', value: '#64748b' },
] as const;

const HEADING_BUTTONS: Array<{ labelKey?: 'editor.body'; label?: string; level: HeadingLevel }> = [
  { labelKey: 'editor.body', level: 0 },
  { label: 'H1', level: 1 },
  { label: 'H2', level: 2 },
  { label: 'H3', level: 3 },
  { label: 'H4', level: 4 },
  { label: 'H5', level: 5 },
];

const CODE_LANGUAGES = [
  { value: '', label: '' },
  { value: 'python', label: 'python' },
  { value: 'javascript', label: 'javascript' },
  { value: 'typescript', label: 'typescript' },
  { value: 'json', label: 'json' },
  { value: 'bash', label: 'bash' },
  { value: 'sql', label: 'sql' },
  { value: 'html', label: 'html' },
  { value: 'css', label: 'css' },
  { value: 'markdown', label: 'markdown' },
];

/** 生成图片或视频的 Markdown 片段；视频前后补齐空行以便独立成 HTML 块 */
function buildMediaInsert(
  doc: Text,
  from: number,
  to: number,
  relative: string,
  kind: PasteMediaKind,
  imageAlt: string,
): { insert: string; cursor: number } {
  if (kind === 'image') {
    const insert = `![${imageAlt}](${relative})`;
    return { insert, cursor: from + insert.length };
  }
  const tag = `<video src="${relative}" controls></video>`;
  const before = doc.sliceString(0, from);
  const after = doc.sliceString(to);
  const prefix =
    before.length > 0 && !before.endsWith('\n\n')
      ? before.endsWith('\n') ? '\n' : '\n\n'
      : '';
  const suffix =
    after.length > 0 && !after.startsWith('\n\n')
      ? after.startsWith('\n') ? '\n' : '\n\n'
      : '';
  return { insert: `${prefix}${tag}${suffix}`, cursor: from + prefix.length + tag.length };
}

function isInsideCodeFence(doc: Text, pos: number): boolean {
  const currentLine = doc.lineAt(pos).number;
  let fenceChar: string | null = null;
  let fenceLength = 0;
  for (let lineNo = 1; lineNo <= currentLine; lineNo += 1) {
    const text = doc.line(lineNo).text.trim();
    const match = text.match(/^(`{3,}|~{3,})/);
    if (!match) continue;
    const marker = match[1];
    if (!fenceChar) {
      fenceChar = marker[0];
      fenceLength = marker.length;
    } else if (marker[0] === fenceChar && marker.length >= fenceLength && text === marker) {
      fenceChar = null;
      fenceLength = 0;
    }
  }
  return fenceChar !== null;
}

/** 读取 CodeMirror 当前生效的折叠区间 */
function currentFoldRanges(state: EditorState): FoldRange[] {
  const decorations = state.field(foldState, false);
  if (!decorations) return [];
  const ranges: FoldRange[] = [];
  decorations.between(0, state.doc.length, (from, to) => {
    ranges.push({ from, to });
  });
  return ranges;
}

/** CodeMirror 6 的 Markdown 源码编辑器 */
export function MarkdownEditor({
  value,
  onChange,
  onCursorOffsetChange,
  onViewportOffsetChange,
  navigation,
  onPasteAsset,
  resolveImageSrc,
  appTheme = 'light',
  collapsedChapters = [],
  collapsedPages = [],
  onFoldChange,
}: MarkdownEditorProps) {
  const { t } = useI18n();
  const { fontSize: editorFontSize } = useDisplaySettings();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const applyingFoldsRef = useRef(false);
  const collapsedChaptersRef = useRef(collapsedChapters);
  const collapsedPagesRef = useRef(collapsedPages);
  const onFoldChangeRef = useRef(onFoldChange);
  const onChangeRef = useRef(onChange);
  const onCursorRef = useRef(onCursorOffsetChange);
  const onViewportRef = useRef(onViewportOffsetChange);
  const onPasteAssetRef = useRef(onPasteAsset);
  const syncingRef = useRef(false);
  const pendingNavigationRef = useRef<number | null>(null);
  const previewCompartmentRef = useRef(new Compartment());
  const themeCompartmentRef = useRef(new Compartment());
  const resolveImageRef = useRef(resolveImageSrc);
  const historyRef = useRef<EditorHistory>(createEditorHistory());
  const restoringRef = useRef(false);
  const lastEditRef = useRef<{ kind: 'type' | 'delete' | 'other'; time: number } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  resolveImageRef.current = resolveImageSrc;
  onViewportRef.current = onViewportOffsetChange;

  const [mode, setMode] = useState<EditorMode>(() => {
    try {
      return localStorage.getItem(MODE_STORAGE_KEY) === 'edit' ? 'edit' : 'preview';
    } catch {
      return 'preview';
    }
  });
  const [customColor, setCustomColor] = useState('#e8463a');
  const [codeLanguage, setCodeLanguage] = useState('python');
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matchIndex, setMatchIndex] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);

  onChangeRef.current = onChange;
  onCursorRef.current = onCursorOffsetChange;
  onPasteAssetRef.current = onPasteAsset;
  onFoldChangeRef.current = onFoldChange;

  const matches = useMemo(
    () => findMatches(value, searchQuery, { caseSensitive }),
    [value, searchQuery, caseSensitive],
  );

  function selectEditorRange(from: number, to: number): void {
    const view = viewRef.current;
    if (!view) return;
    const max = view.state.doc.length;
    const start = Math.max(0, Math.min(from, max));
    const end = Math.max(start, Math.min(to, max));
    view.dispatch({
      selection: EditorSelection.range(start, end),
      effects: EditorView.scrollIntoView(start, { y: 'center', yMargin: 16 }),
    });
  }

  function goToMatch(index: number): void {
    if (matches.length === 0) return;
    const normalized = ((index % matches.length) + matches.length) % matches.length;
    setMatchIndex(normalized);
    const match = matches[normalized];
    selectEditorRange(match.from, match.to);
  }

  function applyHistorySnapshotById(kind: 'past' | 'future', index: number): void {
    const view = viewRef.current;
    if (!view) return;
    const history = historyRef.current;
    const current: EditorSnapshot = {
      doc: view.state.doc.toString(),
      anchor: view.state.selection.main.anchor,
      head: view.state.selection.main.head,
    };
    const target = kind === 'past' ? history.past[index] : history.future[index];
    if (!target) return;
    if (kind === 'past') {
      history.future = [
        current,
        ...history.past.slice(index + 1).reverse(),
        ...history.future,
      ].slice(-EDITOR_HISTORY_LIMIT);
      history.past = history.past.slice(0, index);
    } else {
      history.past = [
        ...history.past,
        ...history.future.slice(index + 1).reverse(),
        current,
      ].slice(-EDITOR_HISTORY_LIMIT);
      history.future = history.future.slice(0, index);
    }
    lastEditRef.current = null;
    applyHistorySnapshot(target);
  }

  function refreshHistoryCounts(): void {
    const past = historyRef.current.past.length;
    const future = historyRef.current.future.length;
    setHistoryCounts((previous) =>
      previous.undo === past && previous.redo === future ? previous : { undo: past, redo: future },
    );
  }

  function recordHistoryForUpdate(update: ViewUpdate): void {
    const userEvent =
      update.transactions
        .map((transaction) => transaction.annotation(Transaction.userEvent))
        .filter((value): value is string => Boolean(value))
        .pop() ?? '';
    const snapshot: EditorSnapshot = {
      doc: update.startState.doc.toString(),
      anchor: update.startState.selection.main.anchor,
      head: update.startState.selection.main.head,
    };
    const kind: 'type' | 'delete' | 'other' = userEvent.startsWith('input.type')
      ? 'type'
      : userEvent.startsWith('delete')
        ? 'delete'
        : 'other';
    const now = Date.now();
    const last = lastEditRef.current;
    // 连续输入/删除在 700ms 内合并为一步；格式按钮、粘贴等动作单独成步
    const grouped =
      last !== null && kind !== 'other' && last.kind === kind && now - last.time < 700;
    if (!grouped) {
      recordEditorSnapshot(historyRef.current, snapshot);
      refreshHistoryCounts();
    }
    lastEditRef.current = { kind, time: now };
  }

  function applyHistorySnapshot(snapshot: EditorSnapshot): void {
    const view = viewRef.current;
    if (!view) return;
    const maxOffset = snapshot.doc.length;
    restoringRef.current = true;
    try {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: snapshot.doc },
        selection: {
          anchor: Math.max(0, Math.min(snapshot.anchor, maxOffset)),
          head: Math.max(0, Math.min(snapshot.head, maxOffset)),
        },
        annotations: Transaction.addToHistory.of(false),
        scrollIntoView: true,
      });
    } finally {
      restoringRef.current = false;
    }
    refreshHistoryCounts();
    view.focus();
  }

  function performUndo(): void {
    const view = viewRef.current;
    if (!view) return;
    const current: EditorSnapshot = {
      doc: view.state.doc.toString(),
      anchor: view.state.selection.main.anchor,
      head: view.state.selection.main.head,
    };
    const target = undoEditorHistory(historyRef.current, current);
    if (!target) return;
    lastEditRef.current = null;
    applyHistorySnapshot(target);
  }

  function performRedo(): void {
    const view = viewRef.current;
    if (!view) return;
    const current: EditorSnapshot = {
      doc: view.state.doc.toString(),
      anchor: view.state.selection.main.anchor,
      head: view.state.selection.main.head,
    };
    const target = redoEditorHistory(historyRef.current, current);
    if (!target) return;
    lastEditRef.current = null;
    applyHistorySnapshot(target);
  }

  function applyFolds(
    view: EditorView,
    chapters: number[],
    pages: number[],
  ): void {
    const ranges = computeDeckFoldRanges(view.state.doc.toString());
    const current = currentFoldRanges(view.state);
    const keyOf = (range: FoldRange) => `${range.from}:${range.to}`;
    const present = new Set(current.map(keyOf));
    const known = new Set(
      [...ranges.chapters, ...ranges.pages]
        .filter((range): range is FoldRange => range !== null)
        .map(keyOf),
    );
    const desired = new Set<string>();
    const effects: Array<ReturnType<typeof foldEffect.of> | ReturnType<typeof unfoldEffect.of>> = [];
    for (const index of chapters) {
      const range = ranges.chapters[index];
      if (!range) continue;
      desired.add(keyOf(range));
      if (!present.has(keyOf(range))) effects.push(foldEffect.of(range));
    }
    for (const index of pages) {
      const range = ranges.pages[index];
      if (!range) continue;
      desired.add(keyOf(range));
      if (!present.has(keyOf(range))) effects.push(foldEffect.of(range));
    }
    for (const range of current) {
      if (known.has(keyOf(range)) && !desired.has(keyOf(range))) {
        effects.push(unfoldEffect.of(range));
      }
    }
    if (effects.length === 0) return;
    applyingFoldsRef.current = true;
    try {
      view.dispatch({ effects });
    } finally {
      applyingFoldsRef.current = false;
    }
  }

  function syncFoldsFromEditor(view: EditorView): void {
    if (applyingFoldsRef.current || !onFoldChangeRef.current) return;
    const ranges = computeDeckFoldRanges(view.state.doc.toString());
    const present = new Set(
      currentFoldRanges(view.state).map((range) => `${range.from}:${range.to}`),
    );
    const folded = (range: FoldRange | null) =>
      range !== null && present.has(`${range.from}:${range.to}`);
    const chapters = ranges.chapters.flatMap((range, index) => (folded(range) ? [index] : []));
    const pages = ranges.pages.flatMap((range, index) => (folded(range) ? [index] : []));
    const same =
      chapters.length === collapsedChaptersRef.current.length &&
      chapters.every((value, index) => value === collapsedChaptersRef.current[index]) &&
      pages.length === collapsedPagesRef.current.length &&
      pages.every((value, index) => value === collapsedPagesRef.current[index]);
    if (same) return;
    collapsedChaptersRef.current = chapters;
    collapsedPagesRef.current = pages;
    onFoldChangeRef.current(chapters, pages);
  }

  useEffect(() => {
    if (!containerRef.current) return;

    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          Prec.highest(
            EditorView.domEventHandlers({
              keydown: (event) => {
                if (event.isComposing || event.altKey) return false;
                if (!event.metaKey && !event.ctrlKey) return false;
                const key = event.key.toLowerCase();
                if (key === 'z') {
                  event.preventDefault();
                  if (event.shiftKey) performRedo();
                  else performUndo();
                  return true;
                }
                if (event.ctrlKey && key === 'y') {
                  event.preventDefault();
                  performRedo();
                  return true;
                }
                if (key === 'f') {
                  event.preventDefault();
                  setSearchOpen(true);
                  window.setTimeout(() => searchInputRef.current?.focus(), 0);
                  return true;
                }
                return false;
              },
              beforeinput: (event) => {
                if (event.inputType === 'historyUndo') {
                  event.preventDefault();
                  performUndo();
                  return true;
                }
                if (event.inputType === 'historyRedo') {
                  event.preventDefault();
                  performRedo();
                  return true;
                }
                return false;
              },
            }),
          ),
          basicSetup,
          themeCompartmentRef.current.of(
            appTheme === 'dark' ? Prec.high(darkEditorTheme) : [],
          ),
          markdown(),
          EditorView.lineWrapping,
          previewCompartmentRef.current.of(
            mode === 'preview'
              ? createLivePreviewExtension(resolveImageRef.current, editorFontSize)
              : [],
          ),
          EditorView.updateListener.of((update) => {
            if (syncingRef.current) return;
            if (update.docChanged) {
              if (!restoringRef.current) recordHistoryForUpdate(update);
              onChangeRef.current(update.state.doc.toString());
            } else if (update.selectionSet) {
              // 移动光标会打断连续输入的合并
              lastEditRef.current = null;
            }
            if (update.docChanged || update.selectionSet) {
              onCursorRef.current?.(update.state.selection.main.head);
            }
            const foldTouched = update.transactions.some((tr) =>
              tr.effects.some((effect) => effect.is(foldEffect) || effect.is(unfoldEffect)),
            );
            if (update.docChanged) {
              applyFolds(update.view, collapsedChaptersRef.current, collapsedPagesRef.current);
            }
            if (update.docChanged || foldTouched) {
              syncFoldsFromEditor(update.view);
            }
          }),
          EditorView.domEventHandlers({
            paste: (event, viewInstance) => {
              const media = getClipboardMediaFile(event);
              if (media) {
                event.preventDefault();
                const handler = onPasteAssetRef.current;
                if (!handler) return true;
                const selection = viewInstance.state.selection.main;
                const { file, kind } = media;
                void (async () => {
                  const relative = await handler(file, kind);
                  if (!relative) return;
                  const currentView = viewRef.current;
                  if (!currentView) return;
                  const doc = currentView.state.doc;
                  const from = Math.min(selection.from, doc.length);
                  const to = Math.min(selection.to, doc.length);
                  const { insert, cursor } = buildMediaInsert(
                    doc,
                    from,
                    to,
                    relative,
                    kind,
                    t('editor.imageAlt'),
                  );
                  currentView.dispatch({
                    changes: { from, to, insert },
                    selection: { anchor: cursor },
                    scrollIntoView: true,
                    userEvent: 'input.paste',
                  });
                })();
                return true;
              }
              const selection = viewInstance.state.selection.main;
              if (isInsideCodeFence(viewInstance.state.doc, selection.from)) return false;
              const tableMarkdown = clipboardToMarkdownTable(
                event.clipboardData?.getData('text/html') ?? '',
                event.clipboardData?.getData('text/plain') ?? '',
              );
              if (!tableMarkdown) return false;
              event.preventDefault();
              const doc = viewInstance.state.doc;
              const before = doc.sliceString(0, selection.from);
              const after = doc.sliceString(selection.to);
              const prefix = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
              const suffix = after.length > 0 && !after.startsWith('\n') ? '\n' : '';
              const insert = `${prefix}${tableMarkdown}${suffix}`;
              const cursor = selection.from + insert.length;
              viewInstance.dispatch({
                changes: { from: selection.from, to: selection.to, insert },
                selection: { anchor: cursor },
                scrollIntoView: true,
                userEvent: 'input.paste',
              });
              return true;
            },
            dragover: (event) => {
              const hasFiles = Array.from(event.dataTransfer?.types ?? []).includes('Files');
              if (!hasFiles) return false;
              event.preventDefault();
              return true;
            },
            drop: (event, viewInstance) => {
              const files = Array.from(event.dataTransfer?.files ?? []);
              if (files.length === 0) return false;
              const media = files
                .map((file) => ({ file, kind: classifyMediaFile(file) }))
                .find(
                  (item): item is { file: File; kind: PasteMediaKind } =>
                    item.kind !== null,
                );
              if (!media) return false;
              event.preventDefault();
              const handler = onPasteAssetRef.current;
              if (!handler) return true;
              const pos =
                viewInstance.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                viewInstance.state.selection.main.from;
              void (async () => {
                const relative = await handler(media.file, media.kind);
                if (!relative) return;
                const currentView = viewRef.current;
                if (!currentView) return;
                const doc = currentView.state.doc;
                const at = Math.min(pos, doc.length);
                const { insert, cursor } = buildMediaInsert(
                  doc,
                  at,
                  at,
                  relative,
                  media.kind,
                  t('editor.imageAlt'),
                );
                currentView.dispatch({
                  changes: { from: at, insert },
                  selection: { anchor: cursor },
                  scrollIntoView: true,
                  userEvent: 'input.paste',
                });
              })();
              return true;
            },
          }),
          EditorView.theme({
            '&': {
              height: '100%',
              fontSize: 'var(--editor-font-size, 14px)',
              backgroundColor: 'var(--surface)',
              color: 'var(--text)',
            },
            '.cm-scroller': {
              fontFamily: "'Consolas', 'SF Mono', Menlo, monospace",
              lineHeight: 'var(--editor-line-height, 1.45)',
              padding: '8px 0',
            },
            '.cm-gutters': {
              backgroundColor: 'var(--editor-gutter-bg, #fafafa)',
              borderRight: '1px solid var(--border)',
              color: 'var(--text-muted)',
            },
            '.cm-content': {
              padding: '0 12px',
              caretColor: 'var(--text)',
              lineHeight: 'var(--editor-line-height, 1.45)',
            },
            // 源码行与实时预览 widget 共用同一行距变量，避免 baseTheme 的 1.4 覆盖设置
            '.cm-line': { lineHeight: 'var(--editor-line-height, 1.45)' },
            '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
            '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
              { backgroundColor: 'rgba(96, 165, 250, 0.32)' },
            '&.cm-focused': { outline: 'none' },
          }),
        ],
      }),
      parent: containerRef.current,
    });
    viewRef.current = view;

    // 源码滚动时把视口顶部所在偏移上报给上层，用于同步预览页
    const handleScroll = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        const currentView = viewRef.current;
        if (!currentView) return;
        try {
          const block = currentView.lineBlockAtHeight(
            Math.max(0, currentView.scrollDOM.scrollTop + 2),
          );
          onViewportRef.current?.(block.from);
        } catch {
          // 编辑器尚未完成布局时忽略
        }
      });
    };
    view.scrollDOM.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      view.scrollDOM.removeEventListener('scroll', handleScroll);
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      view.destroy();
      viewRef.current = null;
    };
    // 只在挂载时创建，外部 value 变化由下方 effect 同步
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (view.state.doc.toString() !== value) {
      syncingRef.current = true;
      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: value },
          annotations: Transaction.addToHistory.of(false),
        });
      } finally {
        syncingRef.current = false;
      }
      // 外部载入/切换文件后清空旧文件的历史
      historyRef.current = createEditorHistory();
      lastEditRef.current = null;
      refreshHistoryCounts();
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: previewCompartmentRef.current.reconfigure(
        mode === 'preview'
          ? createLivePreviewExtension(resolveImageSrc, editorFontSize)
          : [],
      ),
    });
  }, [mode, resolveImageSrc, editorFontSize]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        appTheme === 'dark' ? Prec.high(darkEditorTheme) : [],
      ),
    });
  }, [appTheme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    collapsedChaptersRef.current = collapsedChapters;
    collapsedPagesRef.current = collapsedPages;
    applyFolds(view, collapsedChapters, collapsedPages);
  }, [collapsedChapters, collapsedPages, value]);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // 忽略存储失败
    }
  }, [mode]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !navigation) return;
    const offset = Math.max(0, Math.min(navigation.offset, view.state.doc.length));
    // 只滚动视口、不主动改选区；延后一帧，若用户已开始点击编辑器则取消，
    // 避免内容在鼠标按下期间滚动导致 CodeMirror 误选一大段文字。
    const frame = requestAnimationFrame(() => {
      pendingNavigationRef.current = null;
      const currentView = viewRef.current;
      if (!currentView) return;
      if (navigation.end !== undefined && navigation.end !== offset) {
        const end = Math.max(offset, Math.min(navigation.end, currentView.state.doc.length));
        currentView.dispatch({
          selection: EditorSelection.range(offset, end),
          effects: EditorView.scrollIntoView(offset, { y: 'center', yMargin: 16 }),
        });
      } else {
        currentView.dispatch({
          effects: EditorView.scrollIntoView(offset, { y: 'start', yMargin: 16 }),
        });
      }
    });
    pendingNavigationRef.current = frame;
    return () => {
      cancelAnimationFrame(frame);
      if (pendingNavigationRef.current === frame) pendingNavigationRef.current = null;
    };
  }, [navigation]);

  // 搜索面板打开时自动聚焦；查询变化时定位到第一个匹配
  useEffect(() => {
    if (!searchOpen) return;
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen || matches.length === 0) {
      setMatchIndex(0);
      return;
    }
    setMatchIndex(0);
    const first = matches[0];
    selectEditorRange(first.from, first.to);
    // 只在查询条件变化时跳转，避免编辑文档时抢占输入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, caseSensitive]);

  useEffect(() => {
    if (matchIndex >= matches.length && matches.length > 0) setMatchIndex(0);
  }, [matchIndex, matches.length]);

  const replaceCurrentMatch = () => {
    const view = viewRef.current;
    if (!view || matches.length === 0) return;
    const match = matches[Math.min(matchIndex, matches.length - 1)];
    view.dispatch({
      changes: { from: match.from, to: match.to, insert: replaceQuery },
      selection: { anchor: match.from + replaceQuery.length },
      userEvent: 'input.replace',
      scrollIntoView: true,
    });
  };

  const replaceAllMatches = () => {
    const view = viewRef.current;
    if (!view || matches.length === 0) return;
    view.dispatch({
      changes: matches.map((match) => ({
        from: match.from,
        to: match.to,
        insert: replaceQuery,
      })),
      userEvent: 'input.replace',
    });
  };

  const historyLabel = (snapshot: EditorSnapshot): string => {
    const firstLine =
      snapshot.doc
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0) ?? '';
    const snippet = firstLine.slice(0, 32) || t('editor.historyEmptyDoc');
    return snippet.length < firstLine.length ? `${snippet}…` : snippet;
  };

  const cancelPendingNavigation = () => {
    if (pendingNavigationRef.current !== null) {
      cancelAnimationFrame(pendingNavigationRef.current);
      pendingNavigationRef.current = null;
    }
  };

  const applyFormat = (
    transform: (doc: string, from: number, to: number) => FormatAction,
    refocus = true,
  ) => {
    const view = viewRef.current;
    if (!view) return;
    const selection = view.state.selection.main;
    const action = transform(view.state.doc.toString(), selection.from, selection.to);
    view.dispatch({
      changes: action.changes,
      selection: action.selection,
      userEvent: 'input.format',
      scrollIntoView: true,
    });
    if (refocus) view.focus();
  };

  const toolButton = (label: string, title: string, className: string, onClick: () => void) => (
    <button
      key={title}
      type="button"
      className={`md-tool-btn ${className}`}
      title={title}
      aria-label={title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );

  const formatButton = (kind: MarkdownFormatKind, label: string, title: string, className: string) =>
    toolButton(label, title, className, () =>
      applyFormat((doc, from, to) => toggleMarkdownFormat(doc, from, to, kind)),
    );

  const iconToolButton = (name: IconName, title: string, onClick: () => void) => (
    <IconButton
      name={name}
      title={title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    />
  );

  const formatIconButton = (kind: MarkdownFormatKind, name: IconName, title: string) =>
    iconToolButton(name, title, () =>
      applyFormat((doc, from, to) => toggleMarkdownFormat(doc, from, to, kind)),
    );

  const blockIconButton = (kind: LineBlockKind, name: IconName, title: string) =>
    iconToolButton(name, title, () =>
      applyFormat((doc, from, to) => toggleLineBlock(doc, from, to, kind)),
    );

  return (
    <div
      className="markdown-editor-shell"
      onPointerDownCapture={cancelPendingNavigation}
    >
      <div className="md-toolbar" role="toolbar" aria-label={t('editor.toolbarAria')}>
        <div className="md-tool-group">
          <IconButton
            name="undo"
            title={t('editor.undoTitle', {
              count: historyCounts.undo,
              limit: EDITOR_HISTORY_LIMIT,
            })}
            disabled={historyCounts.undo === 0}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => performUndo()}
          />
          <IconButton
            name="redo"
            title={t('editor.redoTitle', {
              count: historyCounts.redo,
              limit: EDITOR_HISTORY_LIMIT,
            })}
            disabled={historyCounts.redo === 0}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => performRedo()}
          />
        </div>
        <span className="md-tool-sep" aria-hidden="true" />
        <div className="md-tool-group">
          {formatButton('bold', 'B', t('editor.boldTitle'), 'md-tool-bold')}
          {formatButton('italic', 'I', t('editor.italicTitle'), 'md-tool-italic')}
          {formatButton('strike', 'S', t('editor.strikeTitle'), 'md-tool-strike')}
          {formatIconButton('inlineCode', 'inlineCode', t('editor.inlineCodeTitle'))}
          {iconToolButton('link', t('editor.linkTitle'), () =>
            applyFormat((doc, from, to) => insertMarkdownLink(doc, from, to)),
          )}
          {formatButton('underline', 'U', t('editor.underlineTitle'), 'md-tool-underline')}
        </div>
        <span className="md-tool-sep" aria-hidden="true" />
        <div className="md-tool-group">
          {HEADING_BUTTONS.map((item) => {
            const label = item.labelKey ? t(item.labelKey) : item.label ?? '';
            if (item.level === 0) {
              return iconToolButton('body', label, () =>
                applyFormat((doc, from, to) => setHeadingLevel(doc, from, to, 0)),
              );
            }
            const title =
              item.level === 1
                ? t('editor.h1Title')
                : item.level === 2
                  ? t('editor.h2Title')
                  : t('editor.headingTitle', { label });
            return toolButton(
              label,
              title,
              'md-tool-heading',
              () => applyFormat((doc, from, to) => setHeadingLevel(doc, from, to, item.level)),
            );
          })}
        </div>
        <span className="md-tool-sep" aria-hidden="true" />
        <div className="md-tool-group">
          {blockIconButton('quote', 'quote', t('editor.quoteTitle'))}
          {blockIconButton('bullet', 'bulletList', t('editor.bulletTitle'))}
          {blockIconButton('ordered', 'orderedList', t('editor.orderedTitle'))}
          {blockIconButton('task', 'taskList', t('editor.taskTitle'))}
          <select
            className="md-tool-select"
            aria-label={t('editor.codeLangAria')}
            title={t('editor.codeLangTitle')}
            value={codeLanguage}
            onChange={(event) => setCodeLanguage(event.currentTarget.value)}
          >
            {CODE_LANGUAGES.map((language) => (
              <option key={language.value} value={language.value}>
                {language.value === '' ? t('editor.codeLangPlaceholder') : language.label}
              </option>
            ))}
          </select>
          {iconToolButton('codeBlock', t('editor.codeBlockTitle'), () =>
            applyFormat((doc, from, to) => insertCodeBlock(doc, from, to, codeLanguage)),
          )}
        </div>
        <span className="md-tool-sep" aria-hidden="true" />
        <div className="md-tool-group">
          <span className="md-tool-label">{t('editor.color')}</span>
          {TEXT_COLORS.map((color) => {
            const name = t(color.nameKey);
            return (
              <button
                key={color.value}
                type="button"
                className="md-color-swatch"
                style={{ backgroundColor: color.value }}
                title={t('editor.colorTitle', { name })}
                aria-label={t('editor.colorAria', { name })}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  applyFormat((doc, from, to) =>
                    applyInlineStyle(doc, from, to, 'color', color.value),
                  )
                }
              />
            );
          })}
          <input
            type="color"
            className="md-color-picker"
            aria-label={t('editor.customColor')}
            title={t('editor.customColor')}
            value={customColor}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setCustomColor(next);
              applyFormat(
                (doc, from, to) => applyInlineStyle(doc, from, to, 'color', next),
                false,
              );
            }}
          />
        </div>
        <div className="md-tool-group md-tool-group-end">
          <IconButton
            name={collapsedChapters.length > 0 ? 'chevronDown' : 'chevronUp'}
            title={
              collapsedChapters.length > 0
                ? t('editor.unfoldChaptersTitle')
                : t('editor.foldChaptersTitle')
            }
            active={collapsedChapters.length > 0}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const ranges = computeDeckFoldRanges(value).chapters;
              const all = ranges.flatMap((range, index) => (range ? [index] : []));
              onFoldChangeRef.current?.(
                collapsedChapters.length > 0 ? [] : all,
                collapsedPagesRef.current,
              );
            }}
          />
          <IconButton
            name={mode === 'preview' ? 'eye' : 'pencil'}
            title={t('editor.modeLabel', {
              mode: mode === 'preview' ? t('editor.modePreview') : t('editor.modeEdit'),
            })}
            active={mode === 'preview'}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setMode((current) => (current === 'preview' ? 'edit' : 'preview'))}
          />
          <IconButton
            name="search"
            title={t('search.openTitle')}
            active={searchOpen}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setSearchOpen((open) => !open)}
          />
          <IconButton
            name="history"
            title={t('editor.historyTitle')}
            active={historyOpen}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setHistoryOpen((open) => !open)}
          />
        </div>
      </div>
      {searchOpen && (
        <div className="md-search-panel">
          <input
            ref={searchInputRef}
            type="text"
            className="md-search-input"
            value={searchQuery}
            placeholder={t('search.placeholder')}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                goToMatch(matchIndex + (event.shiftKey ? -1 : 1));
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setSearchOpen(false);
              }
            }}
          />
          <span className="md-search-count">
            {matches.length > 0
              ? t('search.count', { current: matchIndex + 1, total: matches.length })
              : t('search.noMatch')}
          </span>
          <button
            type="button"
            className="md-tool-btn"
            title={t('search.prev')}
            disabled={matches.length === 0}
            onClick={() => goToMatch(matchIndex - 1)}
          >
            ↑
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title={t('search.next')}
            disabled={matches.length === 0}
            onClick={() => goToMatch(matchIndex + 1)}
          >
            ↓
          </button>
          <label className="md-search-field">
            <input
              type="checkbox"
              checked={caseSensitive}
              onChange={(event) => setCaseSensitive(event.target.checked)}
            />
            {t('search.caseSensitive')}
          </label>
          <input
            type="text"
            className="md-search-input"
            value={replaceQuery}
            placeholder={t('search.replacePlaceholder')}
            onChange={(event) => setReplaceQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                setSearchOpen(false);
              }
            }}
          />
          <button
            type="button"
            className="md-tool-btn"
            disabled={matches.length === 0}
            onClick={replaceCurrentMatch}
          >
            {t('search.replace')}
          </button>
          <button
            type="button"
            className="md-tool-btn"
            disabled={matches.length === 0}
            onClick={replaceAllMatches}
          >
            {t('search.replaceAll')}
          </button>
        </div>
      )}
      {historyOpen && (
        <div className="md-history-panel">
          <div className="md-history-col">
            <div className="md-history-label">
              {t('editor.historyPast', { count: historyCounts.undo })}
            </div>
            {historyRef.current.past.length === 0 ? (
              <div className="md-history-empty">{t('editor.historyEmpty')}</div>
            ) : (
              historyRef.current.past
                .map((snapshot, index) => ({ snapshot, index }))
                .reverse()
                .map(({ snapshot, index }) => (
                  <button
                    key={`past-${index}`}
                    type="button"
                    className="md-history-item"
                    onClick={() => applyHistorySnapshotById('past', index)}
                  >
                    <span className="md-history-index">{index + 1}</span>
                    <span className="md-history-text">{historyLabel(snapshot)}</span>
                  </button>
                ))
            )}
          </div>
          <div className="md-history-col">
            <div className="md-history-label">
              {t('editor.historyFuture', { count: historyCounts.redo })}
            </div>
            {historyRef.current.future.length === 0 ? (
              <div className="md-history-empty">{t('editor.historyEmpty')}</div>
            ) : (
              historyRef.current.future
                .map((snapshot, index) => ({ snapshot, index }))
                .reverse()
                .map(({ snapshot, index }) => (
                  <button
                    key={`future-${index}`}
                    type="button"
                    className="md-history-item"
                    onClick={() => applyHistorySnapshotById('future', index)}
                  >
                    <span className="md-history-index">{index + 1}</span>
                    <span className="md-history-text">{historyLabel(snapshot)}</span>
                  </button>
                ))
            )}
          </div>
        </div>
      )}
      <div className="editor-host" ref={containerRef} />
    </div>
  );
}
