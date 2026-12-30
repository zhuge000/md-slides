import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CSSProperties,
  ClipboardEvent as ReactClipboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { FlagIcon } from '@/components/FlagIcon';
import { NumberStepper } from '@/components/NumberStepper';
import { Icon, IconButton } from '@/components/Icon';
import { buildAnimationSteps } from '@/core/anim/sequence';
import { resolveFrozenBoxes } from '@/core/layout/blockBox';
import { planSlideImageHiding } from '@/core/layout/imagePlan';
import { countVideoTags, isVideoBlock } from '@/core/layout/videoBlocks';
import { findSlideIndexAtOffset, getVisibleSlideIndices, isSlideHidden } from '@/core/markdown/parseDeck';
import { updateHiddenSlides } from '@/core/markdown/frontmatter';
import type { ExportResult } from '@/features/export/exportPptx';
import { A4PrintPreview } from '@/features/export/A4PrintPreview';
import { exportA4PrintPdf, layoutA4Document, type A4PrintDocument } from '@/features/export/a4Print';
import { exportDeckToHtml } from '@/features/export/exportHtml';
import { exportDeckToImages } from '@/features/export/exportImages';
import { exportProjectZip } from '@/features/export/exportZip';
import { ResourceManagerDialog } from '@/features/assets/ResourceManagerDialog';
import { AboutDialog } from '@/features/project/AboutDialog';
import { NewDeckDialog, ThemeDialog } from '@/features/project/DeckDialogs';
import { AnnotationToolbar } from '@/features/annotations/AnnotationToolbar';
import { BlockAnimationBar } from '@/features/animations/BlockAnimationBar';
import { AnimationOrderPanel } from '@/features/animations/AnimationOrderPanel';
import {
  SlideElementOverlay,
  type FlowImageTarget,
  type TableBlockTarget,
} from '@/features/annotations/SlideElementOverlay';
import { useAnnotationEditor } from '@/features/annotations/useAnnotationEditor';
import { MarkdownEditor, type EditorNavigation } from '@/features/editor/MarkdownEditor';
import { setDisplaySettings, useDisplaySettings } from '@/features/editor/displaySettings';
import { usePptxExport } from '@/features/export/usePptxExport';
import { exportDeckToPdf } from '@/features/export/exportPdf';
import { PlayerOverlay } from '@/features/player/PlayerOverlay';
import { OpenMarkdownDialog } from '@/features/project/OpenMarkdownDialog';
import { SlideList } from '@/features/slides/SlideList';
import {
  toggleLeftPaneHandle,
  toggleRightPaneHandle,
  visiblePaneToggles,
} from '@/features/layout/paneVisibility';
import { getClipboardImageFile } from '@/hooks/clipboardImage';
import { useProjectSession } from '@/hooks/useProjectSession';
import type { ParsedSlide } from '@/core/markdown/parseDeck';
import {
  describeDisplayTargets,
  emitPresenterState,
  getDisplaysSwapped,
  startPresentation,
  stopPresentation,
  subscribePresenterControl,
  subscribePresenterReady,
  toggleDisplaysSwapped,
} from '@/services/presenter';
import {
  APP_VERSION,
  displayAppVersion,
  getAppVersion,
  isTauri,
  setWindowTitle,
} from '@/services/tauri';
import { SlideStage } from '@/renderer/stage/SlideStage';
import { buildAnimationRenderMap } from '@/renderer/stage/animation';
import {
  getInitialMarkdownDialogPath,
  pickImportMarkdownPath,
  pickImportSourceFile,
  readImportFile,
  rememberMarkdownDirectory,
  savePastedAsset,
  writeImportedProject,
} from '@/services/project';
import { importPptx } from '@/core/pptx/importPptx';
import { importDocx } from '@/core/import/docx/importDocx';
import { importPdf } from '@/core/import/pdf/importPdf';
import type { ImportResult } from '@/core/import/types';
import { getRememberedDeckStyle } from '@/core/theme/deckThemes';
import { LOCALE_OPTIONS, useI18n, type MessageKey } from '@/i18n';
import { useDeckStore, type SaveState } from '@/stores/deckStore';
import { useFoldStore } from '@/stores/foldStore';

function saveStateLabel(saveState: SaveState, t: (key: MessageKey) => string): string {
  switch (saveState) {
    case 'saving':
      return t('app.save.saving');
    case 'saved':
      return t('app.save.saved');
    case 'error':
      return t('app.save.error');
    default:
      return t('app.save.pending');
  }
}

const APP_THEME_KEY = 'md-slides:app-theme';
const PRESENTER_ENABLED_KEY = 'md-slides:presenter-enabled';

function readInitialAppTheme(): 'light' | 'dark' {
  try {
    return localStorage.getItem(APP_THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function readInitialPresenterEnabled(): boolean {
  try {
    return localStorage.getItem(PRESENTER_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

const LIST_COLUMN = 232;
const SPLITTER_COLUMN = 16;
const MIN_EDITOR_WIDTH = 280;
const MIN_PREVIEW_WIDTH = 320;
const MIN_SLIDE_LIST_WIDTH = 160;
/** 页面栏拖宽时，MD 与预览窗格至少保留的可操作宽度 */
const MIN_COMPANION_WIDTH = 160;
const MAX_SLIDE_LIST_RATIO = 0.8;
const MAX_EDITOR_WIDTH = 900;

/**
 * 应用壳层：组合编辑区、可拖拽分割栏、幻灯片舞台（含标注编辑）与放映覆盖层。
 */
export function App() {
  const { t, locale, setLocale } = useI18n();
  const markdown = useDeckStore((state) => state.markdown);
  const deck = useDeckStore((state) => state.deck);
  const slideSize = useDeckStore((state) => state.slideSize);
  const currentSlide = useDeckStore((state) => state.currentSlide);
  const isPlaying = useDeckStore((state) => state.isPlaying);
  const playStep = useDeckStore((state) => state.playStep);
  const project = useDeckStore((state) => state.project);
  const layout = useDeckStore((state) => state.layout);
  const opening = useDeckStore((state) => state.opening);
  const saveState = useDeckStore((state) => state.saveState);
  const saveError = useDeckStore((state) => state.saveError);
  const layoutStatus = useDeckStore((state) => state.layoutStatus);
  const layoutMessage = useDeckStore((state) => state.layoutMessage);
  const externalNotice = useDeckStore((state) => state.externalNotice);
  const notice = useDeckStore((state) => state.notice);
  const layoutWritable = useDeckStore((state) => state.layoutWritable);
  const saveRetryCount = useDeckStore((state) => state.saveRetryCount);
  const backup = useDeckStore((state) => state.backup);
  const displaySettings = useDisplaySettings();
  const setMarkdown = useDeckStore((state) => state.setMarkdown);
  const moveSlide = useDeckStore((state) => state.moveSlide);
  const moveSlides = useDeckStore((state) => state.moveSlides);
  const duplicateSlide = useDeckStore((state) => state.duplicateSlide);
  const deleteSlide = useDeckStore((state) => state.deleteSlide);
  const deleteSlides = useDeckStore((state) => state.deleteSlides);
  const collapsedChapters = useFoldStore((state) => state.collapsedChapters);
  const collapsedPages = useFoldStore((state) => state.collapsedPages);
  const galaxyCollapsedChapters = useFoldStore((state) => state.galaxyCollapsedChapters);
  const foldLinkWithEditor = useFoldStore((state) => state.linkWithEditor);
  const toggleGalaxyChapter = useFoldStore((state) => state.toggleGalaxyChapter);
  const setFoldCollapsed = useFoldStore((state) => state.setCollapsed);
  const setFoldLinkWithEditor = useFoldStore((state) => state.setLinkWithEditor);
  const restoreBackup = useDeckStore((state) => state.restoreBackup);
  const selectSlide = useDeckStore((state) => state.selectSlide);
  const nextSlide = useDeckStore((state) => state.nextSlide);
  const prevSlide = useDeckStore((state) => state.prevSlide);
  const stopPlaying = useDeckStore((state) => state.stopPlaying);
  const openMarkdownFile = useDeckStore((state) => state.openMarkdownFile);
  const flushSave = useDeckStore((state) => state.flushSave);
  const reloadFromDisk = useDeckStore((state) => state.reloadFromDisk);
  const dismissExternalNotice = useDeckStore((state) => state.dismissExternalNotice);
  const dismissNotice = useDeckStore((state) => state.dismissNotice);
  const canUndoLayout = useDeckStore((state) => state.layoutHistory.past.length > 0);
  const canRedoLayout = useDeckStore((state) => state.layoutHistory.future.length > 0);
  const undoLayout = useDeckStore((state) => state.undoLayout);
  const redoLayout = useDeckStore((state) => state.redoLayout);
  const setSlideNotes = useDeckStore((state) => state.setSlideNotes);

  const resolveImageSrc = useProjectSession();
  const annotation = useAnnotationEditor();
  const {
    running: exporting,
    progress: exportProgress,
    message: exportMessage,
    result: exportResult,
    error: exportError,
    startExport,
    clearExportNotice,
  } = usePptxExport();

  // 预览面板与分割栏：默认展开，支持拖拽调整编辑区宽度与一键折叠
  const [previewOpen, setPreviewOpen] = useState(true);
  const [editorOpen, setEditorOpen] = useState(true);
  const [editorWidth, setEditorWidth] = useState<number | null>(null);
  const [slideListOpen, setSlideListOpen] = useState(true);
  const [slideListWidth, setSlideListWidth] = useState(LIST_COLUMN);
  const [animPanelOpen, setAnimPanelOpen] = useState(false);
  const [newDeckOpen, setNewDeckOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [pdfMode, setPdfMode] = useState<'raster' | 'vector'>('raster');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [extraExport, setExtraExport] = useState<{
    running: boolean;
    message: string;
    result: ExportResult | null;
    error: string | null;
    kind: 'html' | 'images' | 'zip' | null;
  }>({ running: false, message: '', result: null, error: null, kind: null });
  const [presentationStart, setPresentationStart] = useState(() => Date.now());
  const presentationStartRef = useRef(Date.now());
  const [previewNonce, setPreviewNonce] = useState(0);
  const [appTheme, setAppTheme] = useState<'light' | 'dark'>(readInitialAppTheme);
  const [appVersion, setAppVersion] = useState(() => displayAppVersion(APP_VERSION));
  const [stageZoom, setStageZoom] = useState(100);
  const [stageZoomDraft, setStageZoomDraft] = useState('100');
  const [fitWidthToken, setFitWidthToken] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<{
    blockId: string;
    source: string;
  } | null>(null);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [pdfProgress, setPdfProgress] = useState(0);
  const [pdfMessage, setPdfMessage] = useState('');
  const [pdfResult, setPdfResult] = useState<{
    path: string;
    slideCount: number;
    warnings: string[];
  } | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  /** 编辑画布逐步预览动效：null 为正常编辑，-1 为第一步前 */
  const [editAnimStep, setEditAnimStep] = useState<number | null>(null);
  const [localeMenuOpen, setLocaleMenuOpen] = useState(false);
  const [presenterEnabled, setPresenterEnabled] = useState(readInitialPresenterEnabled);
  const [displaysSwapped, setDisplaysSwapped] = useState(getDisplaysSwapped);
  const [displayTargets, setDisplayTargets] = useState<{
    count: number;
    audience: string;
    presenter: string;
  } | null>(null);
  const [a4DialogOpen, setA4DialogOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [a4Document, setA4Document] = useState<A4PrintDocument | null>(null);
  const [a4Loading, setA4Loading] = useState(false);
  const [a4Page, setA4Page] = useState(0);
  const [a4Exporting, setA4Exporting] = useState(false);
  const [a4Error, setA4Error] = useState<string | null>(null);
  const [a4Result, setA4Result] = useState<ExportResult | null>(null);

  const startImport = useCallback(async () => {
    if (!isTauri()) {
      useDeckStore.getState().showNotice(t('notice.importDesktopOnly'));
      return;
    }
    setImportMessage(null);
    setImporting(true);
    try {
      const source = await pickImportSourceFile();
      if (!source) return;
      const sep = source.includes('\\') ? '\\' : '/';
      const sourceName = source.split(/[\\/]/).pop() ?? 'document';
      const ext = (sourceName.split('.').pop() ?? '').toLowerCase();
      if (!['pptx', 'docx', 'pdf'].includes(ext)) {
        throw new Error(`暂不支持的文件格式：${ext || '未知'}`);
      }
      const stem = sourceName.replace(/\.(pptx|docx|pdf)$/i, '');
      const dir = source.slice(0, source.lastIndexOf(sep));
      const defaultTarget = dir ? `${dir}${sep}${stem}.md` : `${stem}.md`;
      const target = await pickImportMarkdownPath(defaultTarget);
      if (!target) return;
      const targetName = target.split(/[\\/]/).pop() ?? `${stem}.md`;
      const targetStem = targetName.replace(/\.md$/i, '');
      const bytes = await readImportFile(source);
      const currentMeta = useDeckStore.getState().deck.meta;
      const remembered = getRememberedDeckStyle();
      const options = {
        title: stem,
        assetsDirName: `${targetStem}_assets`,
        theme: currentMeta.theme ?? remembered.theme,
        font: currentMeta.font ?? remembered.font,
      };
      const result: ImportResult =
        ext === 'pptx'
          ? await importPptx(bytes, options)
          : ext === 'docx'
            ? await importDocx(bytes, options)
            : await importPdf(bytes, options);
      const layout = result.layout ?? {
        version: 1 as const,
        slideSize: result.slideSize,
        slides: {},
      };
      await writeImportedProject(
        target,
        result.markdown,
        `${JSON.stringify(layout, null, 2)}\n`,
        result.assets,
      );
      await useDeckStore.getState().openMarkdownFile(target);
      setImportMessage(
        result.warnings.length > 0
          ? t('import.doneWithWarnings', {
              count: result.slideCount,
              path: target,
              warnings: result.warnings.join('；'),
            })
          : t('import.done', { count: result.slideCount, path: target }),
      );
    } catch (error) {
      useDeckStore.getState().showNotice(
        t('import.failed', {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setImporting(false);
    }
  }, [t]);

  const startPdfExport = useCallback(async (mode: 'raster' | 'vector') => {
    setPdfError(null);
    setPdfResult(null);
    try {
      const state = useDeckStore.getState();
      if (state.project) {
        await state.flushSave();
        if (useDeckStore.getState().dirty) {
          throw new Error(t('notice.pdfUnsaved'));
        }
      }
      setPdfExporting(true);
      setPdfProgress(0);
      setPdfMessage(t('pdf.exporting'));
      const fresh = useDeckStore.getState();
      const result = await exportDeckToPdf({
        deck: fresh.deck,
        slideSize: fresh.slideSize,
        layout: fresh.layout,
        projectDir: fresh.project?.dir ?? null,
        markdownFile: fresh.project?.markdownFile ?? null,
        theme: fresh.deck.meta.theme,
        font: fresh.deck.meta.font,
        mode,
        onProgress: (current, total, message) => {
          setPdfProgress(total > 0 ? Math.min(1, current / total) : 0);
          setPdfMessage(message);
        },
      });
      if (result) setPdfResult(result);
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : String(error));
    } finally {
      setPdfExporting(false);
      setPdfMessage('');
    }
  }, [t]);

  const startExtraExport = useCallback(async (kind: 'html' | 'images' | 'zip') => {
    setExtraExport({ running: true, message: '', result: null, error: null, kind });
    try {
      const state = useDeckStore.getState();
      if (state.project) {
        await state.flushSave();
        if (useDeckStore.getState().dirty) {
          throw new Error(t('notice.pdfUnsaved'));
        }
      }
      const fresh = useDeckStore.getState();
      const input = {
        deck: fresh.deck,
        slideSize: fresh.slideSize,
        layout: fresh.layout,
        projectDir: fresh.project?.dir ?? null,
        markdownFile: fresh.project?.markdownFile ?? null,
        theme: fresh.deck.meta.theme,
        font: fresh.deck.meta.font,
        onProgress: (_current: number, _total: number, message: string) => {
          setExtraExport((prev) => ({ ...prev, message }));
        },
      };
      const result =
        kind === 'html'
          ? await exportDeckToHtml(input)
          : kind === 'images'
            ? await exportDeckToImages(input)
            : await exportProjectZip();
      if (!result) {
        setExtraExport({ running: false, message: '', result: null, error: null, kind: null });
        return;
      }
      setExtraExport({ running: false, message: '', result, error: null, kind });
    } catch (error) {
      setExtraExport({
        running: false,
        message: '',
        result: null,
        error: error instanceof Error ? error.message : String(error),
        kind,
      });
    }
  }, [t]);

  const handleSwapDisplays = useCallback(() => {
    setDisplaysSwapped(toggleDisplaysSwapped());
  }, []);

  const a4Options = useMemo(
    () => ({
      projectDir: project?.dir ?? null,
      markdownFile: project?.markdownFile ?? null,
      title: deck.meta.title,
      resolveImageSrc,
      warnImage: (src: string) => useDeckStore.getState().showNotice(t('a4.warnImage', { src })),
      // 编辑器字号/行距同时决定幻灯片预览与 A4 打印排版，改设置会重新分页
      textStyle: displaySettings,
    }),
    [project?.dir, project?.markdownFile, deck.meta.title, resolveImageSrc, t, displaySettings],
  );

  useEffect(() => {
    if (!a4DialogOpen) return;
    let disposed = false;
    setA4Loading(true);
    setA4Error(null);
    setA4Result(null);
    void layoutA4Document(markdown, a4Options)
      .then((result) => {
        if (disposed) return;
        setA4Document(result);
        setA4Page(0);
      })
      .catch((error) => {
        if (!disposed) setA4Error(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!disposed) setA4Loading(false);
      });
    return () => {
      disposed = true;
    };
  }, [a4DialogOpen, markdown, a4Options]);

  const startA4Export = useCallback(async () => {
    setA4Error(null);
    setA4Result(null);
    try {
      const state = useDeckStore.getState();
      if (state.project) {
        await state.flushSave();
        if (useDeckStore.getState().dirty) {
          throw new Error(t('notice.pdfUnsaved'));
        }
      }
      setA4Exporting(true);
      const result = await exportA4PrintPdf(markdown, a4Options);
      if (result) setA4Result(result);
    } catch (error) {
      setA4Error(error instanceof Error ? error.message : String(error));
    } finally {
      setA4Exporting(false);
    }
  }, [markdown, a4Options, t]);

  const beginPresentation = useCallback(() => {
    const now = Date.now();
    presentationStartRef.current = now;
    setPresentationStart(now);
    useDeckStore.getState().startPlaying();
  }, []);

  const openBlockEditor = useCallback((blockId: string) => {
    const state = useDeckStore.getState();
    if (!state.project) {
      state.showNotice(t('notice.openMdToEdit'));
      return;
    }
    const block = state.deck.slides[state.currentSlide]?.blocks.find(
      (candidate) => candidate.id === blockId,
    );
    if (!block) return;
    setEditingBlock({ blockId: block.id, source: block.source });
  }, []);

  const handleBlockAnimChange = useCallback(
    (
      blockId: string,
      anim: import('@/core/model/types').AnimSpec | undefined,
    ) => {
      const state = useDeckStore.getState();
      if (!state.project || !state.layoutWritable) return;
      const index = state.currentSlide;
      const existing = state.layout.slides[String(index)];
      const base: import('@/core/model/types').SlidePatch = existing
        ? { ...existing }
        : { mode: 'frozen' };
      const blockAnims = { ...(base.blockAnims ?? {}) };
      if (anim) blockAnims[blockId] = anim;
      else delete blockAnims[blockId];
      if (Object.keys(blockAnims).length > 0) base.blockAnims = blockAnims;
      else delete base.blockAnims;
      const empty =
        !base.boxes &&
        !base.elements &&
        !base.blockAnims &&
        !base.animOrder?.length &&
        !base.hiddenBlocks?.length &&
        !base.notes;
      state.setSlidePatch(index, empty ? undefined : base);
    },
    [],
  );

  const handleAnimationOrderChange = useCallback((order: string[]) => {
    const state = useDeckStore.getState();
    if (!state.project || !state.layoutWritable) return;
    const index = state.currentSlide;
    const existing = state.layout.slides[String(index)] ?? { mode: 'frozen' as const };
    state.setSlidePatch(index, { ...existing, animOrder: order });
  }, []);

  const handleEditPreviewStart = useCallback(() => setEditAnimStep(-1), []);
  const handleEditPreviewNext = useCallback(() => {
    const state = useDeckStore.getState();
    const slide = state.deck.slides[state.currentSlide];
    const patch = state.layout.slides[String(state.currentSlide)];
    const count = slide ? buildAnimationSteps(slide, patch).length : 0;
    setEditAnimStep((previous) => {
      if (previous === null) return null;
      return previous + 1 < count ? previous + 1 : previous;
    });
  }, []);
  const handleEditPreviewEnd = useCallback(() => setEditAnimStep(null), []);

  const saveBlockEditor = useCallback(() => {
    const editing = editingBlock;
    if (!editing) return;
    const state = useDeckStore.getState();
    const block = state.deck.slides[state.currentSlide]?.blocks.find(
      (candidate) => candidate.id === editing.blockId,
    );
    if (!block) {
      setEditingBlock(null);
      return;
    }
    const nextMarkdown =
      state.markdown.slice(0, block.range.start) +
      editing.source +
      state.markdown.slice(block.range.end);
    state.setMarkdown(nextMarkdown);
    setEditingBlock(null);
  }, [editingBlock]);
  const applyStageZoom = useCallback((value: number) => {
    if (!Number.isFinite(value)) return;
    const next = Math.round(Math.min(500, Math.max(10, value)));
    setStageZoom(next);
    setStageZoomDraft(String(next));
  }, []);

  // 双窗口放映：把主窗口当前页/备注同步到演讲者窗口
  const broadcastPresenterState = useCallback(() => {
    if (!isTauri()) return;
    const state = useDeckStore.getState();
    const slide = state.deck.slides[state.currentSlide];
    if (!slide) return;
    const toPlainSlide = (candidate: ParsedSlide): ParsedSlide =>
      ({
        ...candidate,
        blocks: candidate.blocks.map((block) => ({
          id: block.id,
          type: block.type,
          range: block.range,
          source: block.source,
          ...(block.code !== undefined ? { code: block.code } : {}),
        })),
      }) as unknown as ParsedSlide;
    const plainSlide = toPlainSlide(slide);
    const visible = getVisibleSlideIndices(state.deck);
    const position = visible.indexOf(state.currentSlide);
    const nextIndex = position >= 0 ? (visible[position + 1] ?? -1) : -1;
    const nextSlide = nextIndex >= 0 ? state.deck.slides[nextIndex] : undefined;
    const titleOf = (candidate: ParsedSlide | undefined): string => {
      if (!candidate) return '';
      const block =
        candidate.blocks.find((item) => item.type === 'heading') ?? candidate.blocks[0];
      if (!block) return '';
      return block.source
        .replace(/^#{1,6}\s*/, '')
        .replace(/[*_`~]/g, '')
        .split('\n')[0]
        .trim()
        .slice(0, 60);
    };
    const patch = state.layout.slides[String(state.currentSlide)];
    const nextPatch = nextIndex >= 0 ? state.layout.slides[String(nextIndex)] : undefined;
    const stepCount = buildAnimationSteps(slide, patch).length;
    void emitPresenterState({
      slide: plainSlide,
      size: state.slideSize,
      patch,
      index: position >= 0 ? position : state.currentSlide,
      total: visible.length,
      step: state.playStep,
      stepCount,
      notes: patch?.notes ?? '',
      nextTitle: titleOf(nextSlide),
      nextNotes: nextPatch?.notes ?? '',
      projectDir: state.project?.dir ?? null,
      nextSlide: nextSlide ? toPlainSlide(nextSlide) : null,
      nextPatch,
      startedAt: presentationStartRef.current,
      theme: state.deck.meta.theme,
      font: state.deck.meta.font,
    });
  }, []);

  const handlePlayNext = useCallback(() => {
    const state = useDeckStore.getState();
    if (!state.isPlaying) return;
    const slide = state.deck.slides[state.currentSlide];
    const patch = state.layout.slides[String(state.currentSlide)];
    const stepCount = slide ? buildAnimationSteps(slide, patch).length : 0;
    if (state.playStep < stepCount - 1) {
      state.setPlayStep(state.playStep + 1);
    } else {
      state.nextSlide();
    }
  }, []);

  const handlePlayPrev = useCallback(() => {
    const state = useDeckStore.getState();
    if (!state.isPlaying) return;
    if (state.playStep > -1) {
      state.setPlayStep(state.playStep - 1);
    } else {
      state.prevSlide();
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    void subscribePresenterReady(() => {
      if (useDeckStore.getState().isPlaying) broadcastPresenterState();
    }).then((fn) => {
      if (disposed) fn();
      else unlisteners.push(fn);
    });
    void subscribePresenterControl((action) => {
      const state = useDeckStore.getState();
      if (action === 'next') handlePlayNext();
      else if (action === 'prev') handlePlayPrev();
      else if (action === 'exit') state.stopPlaying();
      else if (action === 'swap') handleSwapDisplays();
    }).then((fn) => {
      if (disposed) fn();
      else unlisteners.push(fn);
    });
    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [broadcastPresenterState, handlePlayNext, handlePlayPrev, handleSwapDisplays]);

  useEffect(() => {
    if (!isTauri()) return;
    if (isPlaying) {
      void startPresentation({ presenterEnabled }).then((opened) => {
        if (opened) broadcastPresenterState();
      });
    } else {
      void stopPresentation();
    }
  }, [isPlaying, presenterEnabled, displaysSwapped, broadcastPresenterState]);

  const workspaceRef = useRef<HTMLElement>(null);
  const editorPaneRef = useRef<HTMLElement>(null);
  const stagePaneRef = useRef<HTMLElement>(null);

  // 应用内文件选择器（从上次路径打开，系统对话框在部分 macOS 版本会忽略 defaultPath）
  const [openPickerVisible, setOpenPickerVisible] = useState(false);

  // 画布快捷键：Delete/Backspace 删除选中标注，Ctrl/Cmd+Z/Y 撤销重做（编辑器内由编辑器自己处理）
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (
        !project ||
        isPlaying ||
        openPickerVisible ||
        editingBlock !== null ||
        pdfDialogOpen ||
        a4DialogOpen
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest('.cm-editor, input, textarea, select, [contenteditable="true"]')) {
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && annotation.selectedIds.length > 0) {
        event.preventDefault();
        annotation.deleteSelected();
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redoLayout();
        else undoLayout();
      } else if (key === 'y') {
        event.preventDefault();
        redoLayout();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    project,
    isPlaying,
    openPickerVisible,
    editingBlock,
    pdfDialogOpen,
    a4DialogOpen,
    annotation.selectedIds,
    annotation.deleteSelected,
    undoLayout,
    redoLayout,
  ]);

  // 页面栏与 Markdown 编辑器联动
  const [editorNavigation, setEditorNavigation] = useState<EditorNavigation | null>(null);
  const skipEditorScrollRef = useRef(false);
  const suppressViewportSyncUntilRef = useRef(0);
  const navRequestRef = useRef(0);

  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const contentWidth = workspace.clientWidth - 24;
    const initial = Math.round(
      Math.min(
        MAX_EDITOR_WIDTH,
        Math.max(
          MIN_EDITOR_WIDTH,
          (contentWidth - LIST_COLUMN - SPLITTER_COLUMN * 2) * 0.42,
        ),
      ),
    );
    setEditorWidth((previous) => previous ?? initial);
  }, []);

  const maxEditorWidth = (): number => {
    const workspace = workspaceRef.current;
    if (!workspace) return MAX_EDITOR_WIDTH;
    const contentWidth = workspace.clientWidth - 24;
    const listColumns = (slideListOpen ? slideListWidth : 0) + SPLITTER_COLUMN;
    const previewColumns = SPLITTER_COLUMN + (previewOpen ? MIN_PREVIEW_WIDTH : 0);
    return Math.max(
      MIN_COMPANION_WIDTH,
      Math.min(MAX_EDITOR_WIDTH, contentWidth - listColumns - previewColumns),
    );
  };

  const beginResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!previewOpen || !editorOpen) return;
    const editorPane = editorPaneRef.current;
    if (!editorPane) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = editorPane.getBoundingClientRect().width;
    const maxWidth = maxEditorWidth();
    const minWidth = Math.min(MIN_EDITOR_WIDTH, maxWidth);
    const handleMove = (moveEvent: PointerEvent) => {
      const next = Math.min(maxWidth, Math.max(minWidth, startWidth + (moveEvent.clientX - startX)));
      setEditorWidth(Math.round(next));
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      document.body.classList.remove('resizing-columns');
    };
    document.body.classList.add('resizing-columns');
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const beginResizeList = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!slideListOpen) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = slideListWidth;
    const workspace = workspaceRef.current;
    const contentWidth = workspace ? workspace.clientWidth - 24 : 1280;
    const editorReserve = editorOpen ? MIN_COMPANION_WIDTH : 0;
    const previewReserve = previewOpen ? MIN_COMPANION_WIDTH : 0;
    const maxWidth = Math.max(
      MIN_SLIDE_LIST_WIDTH,
      Math.min(
        Math.round(contentWidth * MAX_SLIDE_LIST_RATIO),
        contentWidth - editorReserve - previewReserve - SPLITTER_COLUMN * 2,
      ),
    );
    const handleMove = (moveEvent: PointerEvent) => {
      const next = Math.min(
        maxWidth,
        Math.max(MIN_SLIDE_LIST_WIDTH, startWidth + (moveEvent.clientX - startX)),
      );
      setSlideListWidth(Math.round(next));
      // 页面栏扩展超过剩余空间时同步收缩 MD 编辑区，避免网格总宽溢出
      if (editorOpen && editorWidth !== null) {
        const editorMax = Math.max(
          MIN_COMPANION_WIDTH,
          contentWidth - next - SPLITTER_COLUMN * 2 - previewReserve,
        );
        if (editorWidth > editorMax) setEditorWidth(Math.round(editorMax));
      }
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      document.body.classList.remove('resizing-columns');
    };
    document.body.classList.add('resizing-columns');
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const listColumnWidth = slideListOpen ? slideListWidth : 0;
  const editorColumn =
    editorWidth !== null ? `${editorWidth}px` : 'minmax(280px, 42%)';
  const workspaceStyle: CSSProperties = {
    gridTemplateColumns: [
      `${listColumnWidth}px`,
      `${SPLITTER_COLUMN}px`,
      ...(editorOpen ? [previewOpen ? editorColumn : 'minmax(0, 1fr)'] : []),
      `${SPLITTER_COLUMN}px`,
      ...(previewOpen || !editorOpen ? ['minmax(0, 1fr)'] : []),
    ].join(' '),
  };

  const slides = deck.slides;
  const safeIndex = Math.min(currentSlide, slides.length - 1);
  const visibleIndices = getVisibleSlideIndices(deck);
  const playPosition = Math.max(0, visibleIndices.indexOf(safeIndex));
  const slide = slides[safeIndex];
  const currentPatch = layout.slides[String(safeIndex)];
  const playSteps = useMemo(
    () => (slide ? buildAnimationSteps(slide, currentPatch) : []),
    [slide, currentPatch],
  );
  const editAnimations = useMemo(
    () =>
      editAnimStep === null
        ? undefined
        : buildAnimationRenderMap(playSteps, editAnimStep),
    [editAnimStep, playSteps],
  );

  useEffect(() => {
    setEditAnimStep(null);
  }, [safeIndex, isPlaying]);
  // 当前页仍显示在 Markdown 流式内容里的图片（含段落/列表中的行内图片），可转为自由图片元素
  const flowImages = useMemo<FlowImageTarget[]>(() => {
    if (!slide) return [];
    return planSlideImageHiding(slide, currentPatch).visibleImages.map((image) => ({
      key: image.key,
      blockId: image.blockId,
      ordinal: image.ordinal,
      src: image.src,
      alt: image.alt,
      occurrence: image.occurrence,
    }));
  }, [slide, currentPatch]);

  // 表格/Mermaid/公式/视频块可移动缩放；带内容块动效的普通块仅用于点击选中高亮
  const tableBlocks = useMemo<TableBlockTarget[]>(() => {
    if (!slide) return [];
    const hidden = new Set(currentPatch?.hiddenBlocks ?? []);
    const imagePlan = planSlideImageHiding(slide, currentPatch);
    const visibleBlocks = slide.blocks.filter((block) => {
      if (hidden.has(block.id)) return false;
      if (block.type === 'image' && (imagePlan.hiddenByBlock.get(block.id)?.length ?? 0) > 0) {
        return false;
      }
      return true;
    });
    const boxes = resolveFrozenBoxes(visibleBlocks, currentPatch, slideSize);
    return slide.blocks
      .filter((block) => {
        if (hidden.has(block.id)) return false;
        if (
          block.type === 'table' ||
          block.type === 'mermaid' ||
          block.type === 'blockquote' ||
          block.type === 'code' ||
          block.type === 'math' ||
          isVideoBlock(block)
        ) {
          return true;
        }
        return Boolean(
          currentPatch?.blockAnims?.[block.id] ?? currentPatch?.boxes?.[block.id]?.anim,
        );
      })
      .map((block) => {
        const box = boxes?.[block.id];
        const kind =
          block.type === 'mermaid'
            ? ('mermaid' as const)
            : block.type === 'table'
              ? ('table' as const)
              : isVideoBlock(block)
                ? ('video' as const)
                : block.type === 'blockquote' || block.type === 'code' || block.type === 'math'
                  ? ('block' as const)
                  : ('content' as const);
        return {
          blockId: block.id,
          kind,
          videoCount: isVideoBlock(block) ? countVideoTags(block) : undefined,
          box: box ? { x: box.x, y: box.y, w: box.w, h: box.h } : undefined,
        };
      });
  }, [slide, currentPatch]);

  const selectedAnimTargetIds = useMemo(() => {
    const ids = annotation.selectedIds.map((id) => `element:${id}`);
    if (annotation.selectedBlockId) ids.push(`block:${annotation.selectedBlockId}`);
    return ids;
  }, [annotation.selectedIds, annotation.selectedBlockId]);

  const handleSelectAnimTarget = useCallback(
    (targetId: string) => {
      if (targetId.startsWith('element:')) {
        annotation.selectElement(targetId.slice('element:'.length));
      } else if (targetId.startsWith('block:')) {
        annotation.selectTableBlock(targetId.slice('block:'.length));
      }
    },
    [annotation.selectElement, annotation.selectTableBlock],
  );

  useEffect(() => {
    if (!isPlaying || !isTauri()) return;
    broadcastPresenterState();
  }, [
    isPlaying,
    safeIndex,
    playStep,
    slide,
    currentPatch,
    slides.length,
    project?.dir,
    layout,
    broadcastPresenterState,
  ]);

  const requestEditorScroll = useCallback((offset: number) => {
    navRequestRef.current += 1;
    setEditorNavigation({ offset, requestId: navRequestRef.current });
  }, []);

  // 页面切换（点页面栏/上一页下一页/光标跨页除外）时把编辑器滚动到该页开头
  useEffect(() => {
    if (skipEditorScrollRef.current) {
      skipEditorScrollRef.current = false;
      return;
    }
    if (slide?.range) {
      suppressViewportSyncUntilRef.current = performance.now() + 450;
      requestEditorScroll(slide.range.start);
    }
    // 只在页序号或打开的文件变化时触发，避免编辑过程中的重解析打断输入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeIndex, project?.markdownPath]);

  const handleEditorCursorOffset = useCallback((offset: number) => {
    suppressViewportSyncUntilRef.current = performance.now() + 150;
    const state = useDeckStore.getState();
    const nextIndex = findSlideIndexAtOffset(state.deck.slides, offset);
    if (nextIndex !== state.currentSlide) {
      skipEditorScrollRef.current = true;
      state.selectSlide(nextIndex);
    }
  }, []);

  const handleEditorViewportOffset = useCallback((offset: number) => {
    // 页面栏/翻页按钮触发的程序化滚动期间，不反向用编辑器视口回写当前页
    if (performance.now() < suppressViewportSyncUntilRef.current) return;
    const state = useDeckStore.getState();
    const nextIndex = findSlideIndexAtOffset(state.deck.slides, offset);
    if (nextIndex !== state.currentSlide) {
      skipEditorScrollRef.current = true;
      state.selectSlide(nextIndex);
    }
  }, []);

  const markUiSlideChange = () => {
    suppressViewportSyncUntilRef.current = performance.now() + 450;
  };

  const handleSelectSlide = (index: number) => {
    markUiSlideChange();
    if (index === safeIndex) {
      const range = slides[index]?.range;
      if (range) requestEditorScroll(range.start);
      return;
    }
    selectSlide(index);
  };

  const handleToggleHidden = (index: number) => {
    const state = useDeckStore.getState();
    const current = state.deck.meta.hiddenSlides ?? [];
    const page = index + 1;
    const next = current.includes(page) ? current.filter((value) => value !== page) : [...current, page];
    state.setMarkdown(updateHiddenSlides(state.markdown, next));
  };

  const handlePreviewPrev = () => {
    markUiSlideChange();
    prevSlide();
  };

  const handlePreviewNext = () => {
    markUiSlideChange();
    nextSlide();
  };

  const handleRefreshPreview = () => {
    void useDeckStore.getState().refreshPreview();
    setPreviewNonce((value) => value + 1);
  };

  const handleEditorPasteAsset = useCallback(
    async (file: File): Promise<string | null> => {
      const state = useDeckStore.getState();
      if (!state.project) {
        state.showNotice(t('notice.openMdToPaste'));
        return null;
      }
      try {
        return await savePastedAsset(state.project.dir, state.project.assetsDir, file);
      } catch (error) {
        state.showNotice(
          t('notice.pasteFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        return null;
      }
    },
    [],
  );

  const handleStagePaste = (event: ReactClipboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const file = getClipboardImageFile(event.nativeEvent);
    if (!file) return;
    event.preventDefault();
    void annotation.pasteImage(file);
  };

  const showLayoutWarning =
    layoutMessage !== null && (layoutStatus === 'invalid' || layoutStatus === 'unsupported');
  useEffect(() => {
    if (!exportMenuOpen && !localeMenuOpen) return;
    const close = () => {
      setExportMenuOpen(false);
      setLocaleMenuOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [exportMenuOpen, localeMenuOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(PRESENTER_ENABLED_KEY, presenterEnabled ? '1' : '0');
    } catch {
      // 忽略本地存储失败
    }
  }, [presenterEnabled]);

  useEffect(() => {
    let disposed = false;
    void describeDisplayTargets().then((targets) => {
      if (!disposed) setDisplayTargets(targets);
    });
    return () => {
      disposed = true;
    };
  }, [displaysSwapped, locale]);

  useEffect(() => {
    document.documentElement.dataset.appTheme = appTheme;
    try {
      localStorage.setItem(APP_THEME_KEY, appTheme);
    } catch {
      // 忽略本地存储失败
    }
  }, [appTheme]);

  useEffect(() => {
    let active = true;
    void getAppVersion().then((value) => {
      if (active) setAppVersion(displayAppVersion(value));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setWindowTitle(`${t('app.name')} v${appVersion}`);
  }, [locale, t, appVersion]);

  const hasBanners =
    Boolean(notice) ||
    externalNotice ||
    showLayoutWarning ||
    Boolean(saveError) ||
    exporting ||
    pdfExporting ||
    extraExport.running ||
    Boolean(pdfError) ||
    Boolean(pdfResult) ||
    Boolean(exportError) ||
    Boolean(importMessage) ||
    Boolean(exportResult) ||
    Boolean(extraExport.result) ||
    Boolean(extraExport.error);

  return (
    <>
    <main className="app-shell">
      <header className="app-header">
        <div className="app-brand">
          <h1 className="app-title">
            {t('app.name')} <span className="app-version">v{appVersion}</span>
          </h1>
          <span className="app-subtitle">
            {deck.meta.title ?? t('app.untitledDeck')} · {deck.meta.aspect ?? '16:9'}
          </span>
          <span className="project-chip" title={project?.markdownPath}>
            {project ? project.markdownFile : t('app.sampleMode')}
          </span>
          {project && (
            <span className={`save-badge save-${saveState}`}>
              {saveStateLabel(saveState, t)}
            </span>
          )}
        </div>
        <div className="app-actions">
          <button
            type="button"
            className="btn btn-ghost app-theme-toggle"
            title={appTheme === 'dark' ? t('app.toLightTheme') : t('app.toDarkTheme')}
            aria-label={appTheme === 'dark' ? t('app.toLightTheme') : t('app.toDarkTheme')}
            onClick={() => setAppTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
          >
            {appTheme === 'dark' ? (
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path
                  d="M10 2.2v2.2M10 15.6v2.2M2.2 10h2.2M15.6 10h2.2M4.5 4.5l1.6 1.6M13.9 13.9l1.6 1.6M15.5 4.5l-1.6 1.6M6.1 13.9l-1.6 1.6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path
                  d="M16.2 12.4A6.6 6.6 0 0 1 7.6 3.8 6.6 6.6 0 1 0 16.2 12.4Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
          <div className="app-menu-wrap">
            <button
              type="button"
              className="btn btn-ghost locale-trigger"
              title={t('language.title')}
              aria-expanded={localeMenuOpen}
              onClick={(event) => {
                event.stopPropagation();
                setLocaleMenuOpen((open) => !open);
                setExportMenuOpen(false);
              }}
            >
              <span className="locale-flag">
                <FlagIcon locale={locale} />
              </span>
              <span className="locale-caret">▾</span>
            </button>
            {localeMenuOpen && (
              <div
                className="app-export-menu locale-menu"
                role="menu"
                onClick={(event) => event.stopPropagation()}
              >
                {LOCALE_OPTIONS.map((option) => (
                  <button
                    key={option.locale}
                    type="button"
                    role="menuitem"
                    className={option.locale === locale ? 'is-selected' : ''}
                    onClick={() => {
                      setLocale(option.locale);
                      setLocaleMenuOpen(false);
                    }}
                  >
                    <span className="locale-flag">
                      <FlagIcon locale={option.locale} />
                    </span>
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <IconButton
            name="newDeck"
            size={18}
            title={t('theme.newDeckTitle')}
            onClick={() => setNewDeckOpen(true)}
            disabled={opening || exporting || pdfExporting}
          />
          <IconButton
            name="pageMd"
            size={18}
            title={opening ? t('app.opening') : t('app.openMd')}
            onClick={() => setOpenPickerVisible(true)}
            disabled={opening || exporting}
          />
          <button
            type="button"
            className="btn btn-ghost btn-with-icon"
            title={importing ? t('app.importingPptx') : t('app.importPptxTitle')}
            onClick={() => void startImport()}
            disabled={importing || opening || exporting || pdfExporting}
          >
            <Icon name="download" />
            <span>{importing ? t('app.importingPptx') : t('app.importPptx')}</span>
          </button>
          <div className="app-menu-wrap">
            <button
              type="button"
              className="btn btn-ghost btn-with-icon"
              title={t('export.menuTitle')}
              aria-expanded={exportMenuOpen}
              onClick={(event) => {
                event.stopPropagation();
                setExportMenuOpen((open) => !open);
                setLocaleMenuOpen(false);
              }}
              disabled={exporting || pdfExporting || extraExport.running || a4Exporting || opening || importing}
            >
              <Icon name="upload" />
              <span>{exporting || extraExport.running ? t('app.exporting') : t('export.menu')}</span>
            </button>
            {exportMenuOpen && (
              <div
                className="app-export-menu"
                role="menu"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void startExport();
                  }}
                >
                  {t('app.exportPptx')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setPdfDialogOpen(true);
                  }}
                >
                  {t('export.pdfSlides')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setA4DialogOpen(true);
                  }}
                >
                  {t('export.pdfA4')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void startExtraExport('images');
                  }}
                >
                  {t('export.images')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void startExtraExport('html');
                  }}
                >
                  {t('export.html')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void startExtraExport('zip');
                  }}
                >
                  {t('export.zip')}
                </button>
              </div>
            )}
          </div>
          <IconButton
            name="info"
            size={18}
            title={t('about.openTitle')}
            onClick={() => setAboutOpen(true)}
          />
        </div>
      </header>

      {hasBanners && (
        <div className="app-banners">
          {notice && (
            <div className="banner banner-error">
              <span className="banner-text">{notice}</span>
              <div className="banner-actions">
                <IconButton name="close" title={t('common.close')} onClick={dismissNotice} />
              </div>
            </div>
          )}
          {externalNotice && (
            <div className="banner banner-warn">
              <span className="banner-text">{t('external.modified')}</span>
              <div className="banner-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void reloadFromDisk()}
                >
                  {t('external.reload')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={dismissExternalNotice}
                >
                  {t('external.ignore')}
                </button>
              </div>
            </div>
          )}
          {showLayoutWarning && (
            <div className="banner banner-warn">
              <span className="banner-text">{layoutMessage}</span>
            </div>
          )}
          {saveError && (
            <div className="banner banner-error">
              <span className="banner-text">
                {t('save.failed', { error: saveError })}
                {saveRetryCount > 0 && saveRetryCount <= 3
                  ? ` · ${t('save.retrying', { count: saveRetryCount })}`
                  : ''}
              </span>
              <div className="banner-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void flushSave()}
                >
                  {t('action.retry')}
                </button>
                {backup && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      restoreBackup();
                      useDeckStore.getState().showNotice(t('save.backupRestored'));
                    }}
                  >
                    {t('save.restoreBackup')}
                  </button>
                )}
              </div>
            </div>
          )}
          {extraExport.running && (
            <div className="banner banner-info">
              <span className="banner-text">{extraExport.message || t('export.preparing')}</span>
            </div>
          )}
          {extraExport.error && (
            <div className="banner banner-error">
              <span className="banner-text">
                {t('export.failed', { error: extraExport.error })}
              </span>
              <div className="banner-actions">
                <IconButton
                  name="close"
                  title={t('common.close')}
                  onClick={() =>
                    setExtraExport({
                      running: false,
                      message: '',
                      result: null,
                      error: null,
                      kind: null,
                    })
                  }
                />
              </div>
            </div>
          )}
          {extraExport.result && extraExport.kind && (
            <div className="banner banner-success">
              <div className="banner-text">
                <div>
                  {t('export.savedTo', { path: extraExport.result.path })}
                </div>
                {extraExport.result.warnings.length > 0 && (
                  <ul className="banner-list">
                    {extraExport.result.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="banner-actions">
                <IconButton
                  name="close"
                  title={t('common.close')}
                  onClick={() =>
                    setExtraExport({
                      running: false,
                      message: '',
                      result: null,
                      error: null,
                      kind: null,
                    })
                  }
                />
              </div>
            </div>
          )}
          {pdfExporting && (
            <div className="banner banner-info">
              <span className="banner-text">{pdfMessage || t('pdf.preparing')}</span>
              <div className="banner-actions">
                <span className="banner-progress">{Math.round(pdfProgress * 100)}%</span>
              </div>
            </div>
          )}
          {importMessage && (
            <div className="banner banner-success">
              <span className="banner-text">{importMessage}</span>
              <div className="banner-actions">
                <IconButton
                  name="close"
                  title={t('common.close')}
                  onClick={() => setImportMessage(null)}
                />
              </div>
            </div>
          )}
          {pdfError && (
            <div className="banner banner-error">
              <span className="banner-text">{t('pdf.failed', { error: pdfError })}</span>
              <div className="banner-actions">
                <IconButton
                  name="close"
                  title={t('common.close')}
                  onClick={() => setPdfError(null)}
                />
              </div>
            </div>
          )}
          {pdfResult && (
            <div className="banner banner-success">
              <div className="banner-text">
                <div>
                  {t('pdf.done', { count: pdfResult.slideCount, path: pdfResult.path })}
                </div>
                {pdfResult.warnings.length > 0 && (
                  <ul className="banner-list">
                    {pdfResult.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="banner-actions">
                <IconButton
                  name="close"
                  title={t('common.close')}
                  onClick={() => setPdfResult(null)}
                />
              </div>
            </div>
          )}
          {exporting && (
            <div className="banner banner-info">
              <span className="banner-text">{exportMessage || t('export.preparing')}</span>
              <div className="banner-actions">
                <span className="banner-progress">{Math.round(exportProgress * 100)}%</span>
              </div>
            </div>
          )}
          {exportError && (
            <div className="banner banner-error">
              <span className="banner-text">{t('export.failed', { error: exportError })}</span>
              <div className="banner-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  title={t('common.close')}
                  aria-label={t('common.close')}
                  onClick={clearExportNotice}
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            </div>
          )}
          {exportResult && (
            <div className="banner banner-success">
              <div className="banner-text">
                <div>
                  {t('export.done', {
                    count: exportResult.slideCount,
                    path: exportResult.path,
                  })}
                </div>
                {exportResult.warnings.length > 0 && (
                  <ul className="banner-list">
                    {exportResult.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="banner-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  title={t('common.close')}
                  aria-label={t('common.close')}
                  onClick={clearExportNotice}
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <section
        ref={workspaceRef}
        className={previewOpen ? 'app-workspace' : 'app-workspace preview-collapsed'}
        style={workspaceStyle}
      >
        {slideListOpen ? (
          <SlideList
            slides={slides}
            chapters={deck.chapters}
            current={safeIndex}
            hiddenSlides={deck.meta.hiddenSlides}
            layout={layout}
            slideSize={slideSize}
            resolveImageSrc={resolveImageSrc}
            onSelect={handleSelectSlide}
            theme={deck.meta.theme}
            font={deck.meta.font}
            onReorder={moveSlide}
            onReorderMany={moveSlides}
            onDuplicate={duplicateSlide}
            onDelete={deleteSlide}
            onDeleteMany={deleteSlides}
            onToggleHidden={handleToggleHidden}
            collapsedChapters={collapsedChapters}
            galaxyCollapsedChapters={galaxyCollapsedChapters}
            linkWithEditor={foldLinkWithEditor}
            onToggleChapter={toggleGalaxyChapter}
            onLinkWithEditorChange={setFoldLinkWithEditor}
          />
        ) : (
          <div className="slide-list-placeholder" aria-hidden="true" />
        )}

        <div
          className={slideListOpen ? 'pane-splitter' : 'pane-splitter collapsed'}
          onPointerDown={slideListOpen ? beginResizeList : undefined}
          title={slideListOpen ? t('splitter.listResizeTitle') : undefined}
        >
          <div className="pane-splitter-bar" />
          <button
            type="button"
            className="pane-splitter-toggle"
            aria-label={slideListOpen ? t('splitter.listCollapse') : t('splitter.listExpand')}
            title={slideListOpen ? t('splitter.listCollapse') : t('splitter.listExpand')}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => setSlideListOpen((open) => !open)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              {slideListOpen ? (
                <path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              ) : (
                <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              )}
            </svg>
          </button>
        </div>

        {editorOpen && (
        <section className="pane pane-editor" ref={editorPaneRef}>
          <div className="pane-head">
            <span className="pane-label">
              {t('editor.sourceLabel')}{project ? ` · ${project.markdownFile}` : ''}
            </span>
            <div className="pane-head-actions">
              <span className="pane-hint">
                {project ? t('editor.autoSave') : t('editor.livePreview')}
              </span>
              <label className="display-setting" title={t('editor.displayTitle')}>
                <span>{t('editor.fontSize')}</span>
                <NumberStepper
                  value={displaySettings.fontSize}
                  step={1}
                  label={t('editor.fontSize')}
                  title={t('editor.displayTitle')}
                  onChange={(value) => setDisplaySettings({ fontSize: value })}
                />
              </label>
              <label className="display-setting" title={t('editor.displayTitle')}>
                <span>{t('editor.lineHeight')}</span>
                <NumberStepper
                  value={displaySettings.lineHeight}
                  step={0.05}
                  label={t('editor.lineHeight')}
                  title={t('editor.displayTitle')}
                  onChange={(value) => setDisplaySettings({ lineHeight: value })}
                />
              </label>
              <IconButton
                name="assets"
                title={t('resources.openTitle')}
                onClick={() => setResourcesOpen(true)}
              />
            </div>
          </div>
          <div className="editor-wrap">
            <MarkdownEditor
              value={markdown}
              onChange={setMarkdown}
              onCursorOffsetChange={handleEditorCursorOffset}
              onViewportOffsetChange={handleEditorViewportOffset}
              navigation={editorNavigation}
              onPasteAsset={handleEditorPasteAsset}
              resolveImageSrc={resolveImageSrc}
              appTheme={appTheme}
              collapsedChapters={collapsedChapters}
              collapsedPages={collapsedPages}
              onFoldChange={setFoldCollapsed}
            />
          </div>
        </section>
        )}

        <div
          className={previewOpen && editorOpen ? 'pane-splitter' : 'pane-splitter collapsed'}
          onPointerDown={previewOpen && editorOpen ? beginResize : undefined}
          title={previewOpen && editorOpen ? t('splitter.resizeTitle') : undefined}
        >
          <div className="pane-splitter-bar" />
          <div className="pane-splitter-handle">
            {visiblePaneToggles({ editorOpen, previewOpen }).left && (
              <button
                type="button"
                className="pane-splitter-toggle"
                aria-label={previewOpen ? t('splitter.editorCollapse') : t('splitter.expand')}
                title={previewOpen ? t('splitter.editorCollapse') : t('splitter.expand')}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => {
                  const next = toggleLeftPaneHandle({ editorOpen, previewOpen });
                  setEditorOpen(next.editorOpen);
                  setPreviewOpen(next.previewOpen);
                }}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            <span className="pane-splitter-divider" aria-hidden="true" />
            {visiblePaneToggles({ editorOpen, previewOpen }).right && (
              <button
                type="button"
                className="pane-splitter-toggle"
                aria-label={editorOpen ? t('splitter.collapse') : t('splitter.editorExpand')}
                title={editorOpen ? t('splitter.collapse') : t('splitter.editorExpand')}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => {
                  const next = toggleRightPaneHandle({ editorOpen, previewOpen });
                  setEditorOpen(next.editorOpen);
                  setPreviewOpen(next.previewOpen);
                }}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {previewOpen && (
          <section
            className="pane pane-stage"
            ref={stagePaneRef}
            tabIndex={-1}
            onPaste={handleStagePaste}
          >
            <div className="pane-head">
              <span className="pane-label">{t('stage.title')}</span>
              <div className="stage-nav">
                <IconButton
                  name="refresh"
                  title={t('stage.refreshTitle')}
                  onClick={handleRefreshPreview}
                />
                <IconButton
                  name="notes"
                  title={t('stage.notesTitle')}
                  active={notesOpen}
                  onClick={() => setNotesOpen((open) => !open)}
                />
                <IconButton
                  name="theme"
                  title={t('theme.buttonTitle')}
                  active={themeOpen}
                  onClick={() => setThemeOpen(true)}
                />
              </div>
            </div>
            {notesOpen && (
              <div className="notes-panel">
                <div className="notes-panel-head">
                  <span>{t('stage.notesHeading', { index: safeIndex + 1 })}</span>
                  <span className="notes-panel-hint">{t('stage.notesHint')}</span>
                </div>
                <textarea
                  className="notes-textarea"
                  value={currentPatch?.notes ?? ''}
                  placeholder={t('stage.notesPlaceholder')}
                  disabled={!project || !layoutWritable}
                  onChange={(event) => setSlideNotes(safeIndex, event.target.value)}
                />
              </div>
            )}
            <AnnotationToolbar
              editable={annotation.editable}
              selected={annotation.selected}
              selectedCount={annotation.selectedIds.length}
              cropActive={
                annotation.cropElementId !== null &&
                annotation.selected?.id === annotation.cropElementId
              }
              onToggleCrop={annotation.toggleCrop}
              onResetCrop={annotation.resetCrop}
              canUndoLayout={canUndoLayout}
              canRedoLayout={canRedoLayout}
              onUndoLayout={undoLayout}
              onRedoLayout={redoLayout}
              onAdd={annotation.addElement}
              onUpdateSelected={annotation.updateSelected}
              onDeleteSelected={annotation.deleteSelected}
              onReorder={annotation.reorderSelected}
              canBringToCanvas={annotation.canBringToCanvas}
              onBringToCanvas={annotation.bringToCanvas}
            />
            {annotation.editable && slide && (
              <BlockAnimationBar
                blocks={slide.blocks}
                patch={currentPatch}
                disabled={!layoutWritable}
                animPanelOpen={animPanelOpen}
                animPanelDisabled={!slide}
                onToggleAnimPanel={() => {
                  const next = !animPanelOpen;
                  setAnimPanelOpen(next);
                  if (!next) setEditAnimStep(null);
                }}
                onChange={handleBlockAnimChange}
              />
            )}
            <div className="stage-body">
            <div
              className={
                isSlideHidden(deck.meta, safeIndex)
                  ? 'stage-wrap is-hidden-preview'
                  : 'stage-wrap'
              }
              onPointerDown={() => stagePaneRef.current?.focus({ preventScroll: true })}
              onDoubleClick={(event) => {
                if (editAnimStep !== null) return;
                const target = event.target as HTMLElement | null;
                const blockEl = target?.closest<HTMLElement>('[data-block-id]');
                const blockId = blockEl?.dataset.blockId;
                if (blockId) {
                  event.preventDefault();
                  openBlockEditor(blockId);
                }
              }}
            >
              <SlideStage
                key={previewNonce}
                slide={slide}
                size={slideSize}
                patch={currentPatch}
                resolveImageSrc={resolveImageSrc}
                uncroppedImageId={annotation.cropElementId}
                animations={editAnimations}
                theme={deck.meta.theme}
                font={deck.meta.font}
                workspace
                autoFit={false}
                zoom={stageZoom}
                onZoomChange={applyStageZoom}
                fitWidthToken={fitWidthToken}
                renderOverlay={
                  annotation.editable &&
                  editAnimStep === null &&
                  ((currentPatch?.elements?.length ?? 0) > 0 ||
                    flowImages.length > 0 ||
                    tableBlocks.length > 0)
                    ? (scale) => (
                        <SlideElementOverlay
                          size={slideSize}
                          scale={scale}
                          elements={currentPatch?.elements ?? []}
                          flowImages={flowImages}
                          tableBlocks={tableBlocks}
                          selectedId={annotation.selectedId}
                          selectedIds={annotation.selectedIds}
                          selectedTableId={annotation.selectedBlockId}
                          cropElementId={annotation.cropElementId}
                          cropDraft={annotation.cropDraft}
                          onSelect={annotation.selectElement}
                          onToggleSelect={annotation.toggleElement}
                          onSelectTable={annotation.selectTableBlock}
                          onChange={annotation.updateElement}
                          onChangeCrop={annotation.updateImageCrop}
                          onPromoteFlowImage={annotation.promoteFlowImage}
                          onFreezeTable={annotation.freezeTableBlock}
                          onChangeTableBox={annotation.updateTableBox}
                          onGestureStart={annotation.beginLayoutGesture}
                          onGestureEnd={annotation.endLayoutGesture}
                          onDoubleClickBlock={openBlockEditor}
                        />
                      )
                    : undefined
                }
              />
            </div>
            {slide && animPanelOpen && (
              <aside className="anim-order-sidebar">
                <AnimationOrderPanel
                  slide={slide}
                  patch={currentPatch}
                  disabled={!layoutWritable}
                  previewStep={editAnimStep}
                  selectedTargetIds={selectedAnimTargetIds}
                  onSelectTarget={handleSelectAnimTarget}
                  onChangeOrder={handleAnimationOrderChange}
                  onPreviewStart={handleEditPreviewStart}
                  onPreviewNext={handleEditPreviewNext}
                  onPreviewEnd={handleEditPreviewEnd}
                />
              </aside>
            )}
            </div>
            <div className="stage-foot">
              <div className="stage-nav">
                <IconButton
                  name="prev"
                  title={t('common.prevPage')}
                  onClick={handlePreviewPrev}
                  disabled={safeIndex <= 0}
                />
                <span className="page-indicator">
                  {safeIndex + 1} / {slides.length}
                </span>
                <IconButton
                  name="next"
                  title={t('common.nextPage')}
                  onClick={handlePreviewNext}
                  disabled={safeIndex >= slides.length - 1}
                />
              </div>
              <div className="stage-zoom" title={t('stage.zoomTitle')}>
                <Icon name="zoom" size={15} />
                <input
                  type="range"
                  className="stage-zoom-slider"
                  min={10}
                  max={500}
                  step={5}
                  value={stageZoom}
                  aria-label={t('stage.zoom')}
                  onChange={(event) => applyStageZoom(Number(event.target.value))}
                />
                <input
                  type="number"
                  className="stage-zoom-input"
                  min={10}
                  max={500}
                  step={5}
                  value={stageZoomDraft}
                  aria-label={t('stage.zoom')}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setStageZoomDraft(raw);
                    const value = Number(raw);
                    if (raw !== '' && value >= 10 && value <= 500) setStageZoom(Math.round(value));
                  }}
                  onBlur={() => setStageZoomDraft(String(stageZoom))}
                />
                <span className="stage-zoom-unit">%</span>
                <IconButton
                  name="fitWidth"
                  title={t('stage.fitWidth')}
                  onClick={() => setFitWidthToken((token) => token + 1)}
                />
              </div>
              <div className="stage-foot-actions">
                <label className="presenter-toggle" title={t('app.presenterViewTitle')}>
                  <input
                    type="checkbox"
                    checked={presenterEnabled}
                    onChange={(event) => setPresenterEnabled(event.target.checked)}
                  />
                  <span>{t('app.presenterView')}</span>
                </label>
                {presenterEnabled && (
                  <IconButton
                    name="swap"
                    title={t('app.swapDisplaysTitle', {
                      audience: displayTargets?.audience ?? '—',
                      presenter: displayTargets?.presenter ?? '—',
                    })}
                    onClick={handleSwapDisplays}
                  />
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-with-icon"
                  onClick={beginPresentation}
                >
                  <Icon name="play" />
                  <span>{t('app.play')}</span>
                </button>
              </div>
            </div>
          </section>
        )}
      </section>

      {pdfDialogOpen && (
        <div className="file-dialog-backdrop" onClick={() => setPdfDialogOpen(false)}>
          <div
            className="deck-dialog"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="deck-dialog-head">
              <strong>{t('pdf.dialogTitle')}</strong>
              <IconButton
                name="close"
                title={t('common.close')}
                onClick={() => setPdfDialogOpen(false)}
              />
            </div>
            <div className="deck-dialog-body">
              <label className="pdf-mode-option">
                <input
                  type="radio"
                  name="pdf-mode"
                  checked={pdfMode === 'raster'}
                  onChange={() => setPdfMode('raster')}
                />
                <span>
                  <strong>{t('pdf.modeRaster')}</strong>
                  <em>{t('pdf.modeRasterHint')}</em>
                </span>
              </label>
              <label className="pdf-mode-option">
                <input
                  type="radio"
                  name="pdf-mode"
                  checked={pdfMode === 'vector'}
                  onChange={() => setPdfMode('vector')}
                />
                <span>
                  <strong>{t('pdf.modeVector')}</strong>
                  <em>{t('pdf.modeVectorHint')}</em>
                </span>
              </label>
            </div>
            <div className="deck-dialog-foot">
              <span className="deck-dialog-hint">{t('pdf.dialogHint')}</span>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setPdfDialogOpen(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setPdfDialogOpen(false);
                  void startPdfExport(pdfMode);
                }}
              >
                {t('pdf.start')}
              </button>
            </div>
          </div>
        </div>
      )}

      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}

      {a4DialogOpen && (
        <div className="file-dialog-backdrop" onClick={() => setA4DialogOpen(false)}>
          <div
            className="deck-dialog a4-dialog"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="deck-dialog-head">
              <strong>{t('a4.title')}</strong>
              <IconButton
                name="close"
                title={t('common.close')}
                onClick={() => setA4DialogOpen(false)}
              />
            </div>
            <A4PrintPreview
              document={a4Document}
              loading={a4Loading}
              page={a4Page}
              onPageChange={setA4Page}
            />
            {(a4Error || a4Result) && (
              <div className="a4-dialog-messages">
                {a4Error && (
                  <div className="deck-dialog-error">{t('a4.failed', { error: a4Error })}</div>
                )}
                {a4Result && (
                  <div className="deck-dialog-success">
                    {t('a4.done', { count: a4Result.slideCount, path: a4Result.path })}
                  </div>
                )}
              </div>
            )}
            <div className="deck-dialog-foot">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setA4DialogOpen(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={a4Loading || a4Exporting}
                onClick={() => void startA4Export()}
              >
                {a4Exporting ? t('a4.exporting') : t('a4.start')}
              </button>
            </div>
          </div>
        </div>
      )}

      <NewDeckDialog open={newDeckOpen} onClose={() => setNewDeckOpen(false)} />
      <ThemeDialog open={themeOpen} onClose={() => setThemeOpen(false)} />
      <ResourceManagerDialog open={resourcesOpen} onClose={() => setResourcesOpen(false)} />

      {editingBlock && (
        <div className="file-dialog-backdrop">
          <div className="block-edit-dialog" role="dialog" aria-modal="true">
            <div className="block-edit-head">
              <strong>{t('blockEdit.title')}</strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                title={t('common.close')}
                aria-label={t('common.close')}
                onClick={() => setEditingBlock(null)}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
            <textarea
              className="block-edit-textarea"
              autoFocus
              value={editingBlock.source}
              onChange={(event) =>
                setEditingBlock((current) =>
                  current ? { ...current, source: event.target.value } : current,
                )
              }
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  saveBlockEditor();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setEditingBlock(null);
                }
              }}
            />
            <div className="block-edit-foot">
              <span className="block-edit-hint">{t('blockEdit.hint')}</span>
              <div className="block-edit-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setEditingBlock(null)}
                >
                  {t('common.cancel')}
                </button>
                <button type="button" className="btn btn-primary" onClick={saveBlockEditor}>
                  {t('common.save')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <OpenMarkdownDialog
        open={openPickerVisible}
        initialPath={getInitialMarkdownDialogPath(project?.markdownPath ?? project?.dir ?? null)}
        onCancel={() => setOpenPickerVisible(false)}
        onOpen={(path) => {
          setOpenPickerVisible(false);
          rememberMarkdownDirectory(path);
          void openMarkdownFile(path);
        }}
      />

      {isPlaying && (
        <PlayerOverlay
          slide={slide}
          size={slideSize}
          patch={currentPatch}
          index={playPosition}
          total={visibleIndices.length}
          visibleIndices={visibleIndices}
          steps={playSteps}
          step={playStep}
          onNext={handlePlayNext}
          onPrev={handlePlayPrev}
          onGoTo={selectSlide}
          onExit={stopPlaying}
          resolveImageSrc={resolveImageSrc}
          startedAt={presentationStart}
          theme={deck.meta.theme}
          font={deck.meta.font}
        />
      )}
    </main>
    </>
  );
}
