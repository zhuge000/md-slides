import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon, IconButton } from '@/components/Icon';
import { getSlideTitle, type DeckChapter, type ParsedSlide } from '@/core/markdown/parseDeck';
import { useI18n } from '@/i18n';
import type { LayoutPatch, SlideSize } from '@/core/model/types';
import { SlideStage } from '@/renderer/stage/SlideStage';
import { confirmAction } from '@/services/project';

type SlideListViewMode = 'single' | 'galaxy';

interface SlideListProps {
  slides: ParsedSlide[];
  chapters: DeckChapter[];
  current: number;
  /** 隐藏页的 1-based 页码 */
  hiddenSlides?: number[];
  layout: LayoutPatch;
  slideSize: SlideSize;
  resolveImageSrc?: (src: string) => string;
  onSelect: (index: number) => void;
  /** 文稿主题与字体（悬浮预览与画布一致） */
  theme?: string;
  font?: string;
  /** 拖拽排序 / 复制 / 删除 */
  onReorder?: (from: number, to: number) => void;
  /** 多选整组拖拽：插入到原始 insertBefore 页之前（等于总页数时为末尾） */
  onReorderMany?: (indices: number[], insertBefore: number) => void;
  onDuplicate?: (index: number) => void;
  onDelete?: (index: number) => void;
  onDeleteMany?: (indices: number[]) => void;
  onToggleHidden?: (index: number) => void;
  /** MD 窗口折叠的章节 */
  collapsedChapters?: number[];
  /** Galaxy 独立折叠的章节（联动关闭时） */
  galaxyCollapsedChapters?: number[];
  linkWithEditor?: boolean;
  onToggleChapter?: (index: number) => void;
  onLinkWithEditorChange?: (linked: boolean) => void;
}

interface HoverPreview {
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

const PREVIEW_WIDTH = 340;
const VIEWPORT_GAP = 8;
const GHOST_WIDTH = 156;
const VIEW_MODE_KEY = 'md-slides:slide-list-view';
const NUMBER_HIDDEN_KEY = 'md-slides:slide-list-number-hidden';

function readStoredFlag(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === '1';
  } catch {
    return fallback;
  }
}

function writeStoredFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // 忽略存储异常
  }
}

interface GalaxyThumbProps {
  index: number;
  slide: ParsedSlide;
  layout: LayoutPatch;
  slideSize: SlideSize;
  resolveImageSrc?: (src: string) => string;
  theme?: string;
  font?: string;
}

/** 视口附近才挂载 SlideStage，避免几十页同时渲染造成卡顿；拖拽中插入点变化也不重渲染 */
const GalaxyThumb = memo(function GalaxyThumb({
  index,
  slide,
  layout,
  slideSize,
  resolveImageSrc,
  theme,
  font,
}: GalaxyThumbProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div ref={ref} className="galaxy-thumb">
      {visible ? (
        <SlideStage
          slide={slide}
          size={slideSize}
          patch={layout.slides[String(index)]}
          resolveImageSrc={resolveImageSrc}
          theme={theme}
          font={font}
          autoFit={false}
        />
      ) : (
        <div className="galaxy-thumb-placeholder" />
      )}
    </div>
  );
});

/** 一次拖拽会话的可视状态；只有 insertBefore 变化才触发列表重渲染 */
interface DragSession {
  /** 被拖页的原始索引（升序） */
  indices: number[];
  /** 插入到原始第 insertBefore 页之前；等于总页数表示末尾 */
  insertBefore: number;
  /** 拖拽开始时的指针位置，用于初始化跟随预览 */
  origin: { x: number; y: number };
}

interface DragGhostProps {
  indices: number[];
  label: string;
  slides: ParsedSlide[];
  layout: LayoutPatch;
  slideSize: SlideSize;
  resolveImageSrc?: (src: string) => string;
  theme?: string;
  font?: string;
}

/** 跟随指针的拖拽预览：真实渲染被拖页，多选时显示堆叠层数与数量角标 */
const DragGhost = memo(function DragGhost({
  indices,
  label,
  slides,
  layout,
  slideSize,
  resolveImageSrc,
  theme,
  font,
}: DragGhostProps) {
  const height = Math.round((GHOST_WIDTH * slideSize.h) / slideSize.w);
  const index = indices[0];
  const slide = slides[index];
  return (
    <div
      className="slide-drag-ghost-body"
      data-stack={indices.length > 1 ? 'multi' : undefined}
      style={{ width: GHOST_WIDTH }}
    >
      <div className="slide-drag-ghost-page" style={{ width: GHOST_WIDTH, height }}>
        {slide ? (
          <SlideStage
            slide={slide}
            size={slideSize}
            patch={layout.slides[String(index)]}
            resolveImageSrc={resolveImageSrc}
            theme={theme}
            font={font}
            autoFit={false}
          />
        ) : null}
      </div>
      <div className="slide-drag-ghost-label">
        <span className="slide-drag-ghost-count">
          {indices.length > 1 ? `×${indices.length}` : '1'}
        </span>
        <span className="slide-drag-ghost-pages">{label}</span>
      </div>
    </div>
  );
});

/** 左侧页面列表 */
export function SlideList({
  slides,
  chapters,
  current,
  hiddenSlides = [],
  layout,
  slideSize,
  resolveImageSrc,
  onSelect,
  theme,
  font,
  onReorder,
  onReorderMany,
  onDuplicate,
  onDelete,
  onDeleteMany,
  onToggleHidden,
  collapsedChapters = [],
  galaxyCollapsedChapters = [],
  linkWithEditor = true,
  onToggleChapter,
  onLinkWithEditorChange,
}: SlideListProps) {
  const { t } = useI18n();
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hideTimerRef = useRef<number | null>(null);
  const [hover, setHover] = useState<HoverPreview | null>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const [viewMode, setViewMode] = useState<SlideListViewMode>(() =>
    localStorage.getItem(VIEW_MODE_KEY) === 'galaxy' ? 'galaxy' : 'single',
  );
  const [numberWithHidden, setNumberWithHidden] = useState(() =>
    readStoredFlag(NUMBER_HIDDEN_KEY, true),
  );
  const [selected, setSelected] = useState<number[]>([]);
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(null);

  const hiddenSet = useMemo(() => new Set(hiddenSlides), [hiddenSlides]);
  const isHidden = (index: number) => hiddenSet.has(index + 1);
  const visibleNumberMap = useMemo(() => {
    const map = new Map<number, number>();
    let count = 0;
    slides.forEach((_, index) => {
      if (!hiddenSet.has(index + 1)) map.set(index, ++count);
    });
    return map;
  }, [slides, hiddenSet]);
  const displayNumber = (index: number) =>
    numberWithHidden ? index + 1 : (visibleNumberMap.get(index) ?? null);
  const activeChapterFolds = viewMode === 'galaxy' && !linkWithEditor
    ? galaxyCollapsedChapters
    : collapsedChapters;

  const groups = useMemo(() => {
    const list = chapters.length > 0
      ? chapters
      : [{ title: '', startSlide: 0, endSlide: slides.length - 1, headingRange: null }];
    return list
      .map((chapter, chapterIndex) => ({
        chapter,
        chapterIndex,
        indices: slides
          .map((_, index) => index)
          .filter((index) => index >= chapter.startSlide && index <= chapter.endSlide),
      }))
      .filter((group) => group.indices.length > 0);
  }, [chapters, slides]);

  useEffect(() => {
    setSelected((prev) => prev.filter((index) => index < slides.length));
  }, [slides.length]);

  useEffect(() => {
    writeStoredFlag(VIEW_MODE_KEY, viewMode === 'galaxy');
  }, [viewMode]);

  useEffect(() => {
    writeStoredFlag(NUMBER_HIDDEN_KEY, numberWithHidden);
  }, [numberWithHidden]);

  const handleCardClick = (index: number, event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (event.shiftKey && selectionAnchor !== null) {
      const from = Math.min(selectionAnchor, index);
      const to = Math.max(selectionAnchor, index);
      const range = Array.from({ length: to - from + 1 }, (_, offset) => from + offset);
      setSelected(range);
    } else if (event.ctrlKey || event.metaKey) {
      setSelected((prev) =>
        prev.includes(index) ? prev.filter((value) => value !== index) : [...prev, index].sort((a, b) => a - b),
      );
      setSelectionAnchor(index);
    } else {
      setSelected([index]);
      setSelectionAnchor(index);
    }
    onSelect(index);
  };

  const deleteIndices = (indices: number[]) => {
    if (indices.length === 0) return;
    if (indices.length === 1) {
      void confirmAction(
        t('slides.deleteConfirm', { index: indices[0] + 1 }),
        t('slides.deleteTitle'),
      ).then((confirmed) => {
        if (confirmed) onDelete?.(indices[0]);
      });
      return;
    }
    void confirmAction(
      t('slides.deleteConfirmMulti', { count: indices.length }),
      t('slides.deleteTitle'),
    ).then((confirmed) => {
      if (!confirmed) return;
      if (onDeleteMany) onDeleteMany(indices);
      else [...indices].sort((a, b) => b - a).forEach((index) => onDelete?.(index));
    });
  };

  useEffect(() => {
    itemRefs.current[current]?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const showPreview = (index: number, element: HTMLElement) => {
    if (drag) return;
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      const rect = element.getBoundingClientRect();
      const height = Math.round((PREVIEW_WIDTH * slideSize.h) / slideSize.w);
      let left = rect.right + 10;
      if (left + PREVIEW_WIDTH > window.innerWidth - VIEWPORT_GAP) {
        left = Math.max(VIEWPORT_GAP, rect.left - PREVIEW_WIDTH - 10);
      }
      const top = Math.min(
        Math.max(VIEWPORT_GAP, rect.top - 32),
        Math.max(VIEWPORT_GAP, window.innerHeight - height - VIEWPORT_GAP),
      );
      setHover({ index, left, top, width: PREVIEW_WIDTH, height });
    }, 140);
  };

  const scheduleHide = () => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setHover(null);
    }, 100);
  };

  const hideNow = () => {
    clearHideTimer();
    setHover(null);
  };

  // 页面内容或布局变化后，若预览页已不存在则自动关闭
  useEffect(() => {
    if (hover && hover.index >= slides.length) setHover(null);
  }, [hover, slides.length]);

  const hoverSlide = hover ? slides[hover.index] : undefined;

  useEffect(() => () => dragCleanupRef.current?.(), []);

  // 用指针拖拽代替原生 HTML5 DnD：单页模式的 <button> 与 Galaxy 缩略图都能稳定触发。
  // setPointerCapture 避免 WebView2 按缩略图 <img> 启动原生拖拽并发出 pointercancel。
  // 拖拽过程中只更新跟随预览与插入位置，松开（pointerup）才调用排序回调。
  const dragHandlers = (index: number) => ({
    draggable: false,
    onDragStart: (event: React.DragEvent) => event.preventDefault(),
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if ((!onReorderMany && !onReorder) || event.button !== 0) return;
      if ((event.target as HTMLElement).closest('.slide-item-actions, .galaxy-card-actions')) return;
      const origin = event.currentTarget;
      dragCleanupRef.current?.();
      const startX = event.clientX;
      const startY = event.clientY;
      const indices =
        selected.includes(index) && selected.length > 1
          ? [...selected].sort((a, b) => a - b)
          : [index];
      const horizontal = viewMode === 'galaxy';
      let active = false;
      let insertBefore = index;
      try {
        origin.setPointerCapture(event.pointerId);
      } catch {
        // 指针已释放时由 window 监听兜底
      }
      /** 命中卡片并判断指针落在其前半区还是后半区 */
      const hitCard = (x: number, y: number): { index: number; before: boolean } | null => {
        for (const element of document.elementsFromPoint(x, y)) {
          const row = element.closest<HTMLElement>('[data-slide-index]');
          if (!row) continue;
          const parsed = Number(row.dataset.slideIndex);
          if (!Number.isInteger(parsed)) continue;
          const rect = row.getBoundingClientRect();
          return {
            index: parsed,
            before: horizontal ? x < rect.left + rect.width / 2 : y < rect.top + rect.height / 2,
          };
        }
        return null;
      };
      /** 网格空隙时取最近的可见卡片，避免插入线在移动中丢失 */
      const nearestCard = (x: number, y: number): { index: number; before: boolean } | null => {
        let best: { index: number; before: boolean; distance: number } | null = null;
        for (const row of document.querySelectorAll<HTMLElement>('[data-slide-index]')) {
          const rect = row.getBoundingClientRect();
          const distance = Math.hypot(
            x - Math.max(rect.left, Math.min(x, rect.right)),
            y - Math.max(rect.top, Math.min(y, rect.bottom)),
          );
          if (!best || distance < best.distance) {
            best = {
              index: Number(row.dataset.slideIndex),
              before: horizontal ? x < rect.left + rect.width / 2 : y < rect.top + rect.height / 2,
              distance,
            };
          }
        }
        return best;
      };
      const computeInsert = (x: number, y: number): number => {
        const hit = hitCard(x, y) ?? nearestCard(x, y);
        if (!hit) return insertBefore;
        return hit.before ? hit.index : hit.index + 1;
      };
      const handleMove = (move: PointerEvent) => {
        if (!active && Math.hypot(move.clientX - startX, move.clientY - startY) < 6) return;
        if (!active) {
          active = true;
          setDrag({ indices, insertBefore, origin: { x: move.clientX, y: move.clientY } });
          hideNow();
        }
        move.preventDefault();
        const ghost = ghostRef.current;
        if (ghost) {
          ghost.style.transform = `translate3d(${move.clientX + 14}px, ${move.clientY + 12}px, 0)`;
        }
        const next = computeInsert(move.clientX, move.clientY);
        if (next !== insertBefore) {
          insertBefore = next;
          setDrag((prev) => (prev ? { ...prev, insertBefore: next } : prev));
        }
      };
      const finish = (cancelled: boolean) => {
        dragCleanupRef.current?.();
        if (!active) return;
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
        if (!cancelled) {
          if (onReorderMany) {
            onReorderMany(indices, insertBefore);
            // 选中集合随整组迁移，避免移动后高亮落在错误的页上
            const moving = new Set(indices);
            const rest = slides.map((_, value) => value).filter((value) => !moving.has(value));
            const position = insertBefore - indices.filter((value) => value < insertBefore).length;
            const order = [...rest.slice(0, position), ...indices, ...rest.slice(position)];
            setSelected(indices.map((value) => order.indexOf(value)));
            setSelectionAnchor(order.indexOf(indices[0]));
          } else if (onReorder) {
            const from = indices[0];
            const to = insertBefore > from ? insertBefore - 1 : insertBefore;
            onReorder(from, Math.max(0, Math.min(slides.length - 1, to)));
          }
        }
        setDrag(null);
      };
      const handleUp = () => finish(false);
      const handleCancel = () => finish(true);
      dragCleanupRef.current = () => {
        origin.removeEventListener('pointermove', handleMove);
        origin.removeEventListener('pointerup', handleUp);
        origin.removeEventListener('pointercancel', handleCancel);
        try {
          origin.releasePointerCapture(event.pointerId);
        } catch {
          // 指针已释放
        }
        dragCleanupRef.current = null;
      };
      origin.addEventListener('pointermove', handleMove, { passive: false });
      origin.addEventListener('pointerup', handleUp);
      origin.addEventListener('pointercancel', handleCancel);
    },
  });

  /** 插入线旁标注「哪两页之间」，按当前编号规则显示 */
  const insertLabel = drag
    ? (() => {
        const before = drag.insertBefore > 0 ? displayNumber(drag.insertBefore - 1) : null;
        const after = drag.insertBefore < slides.length ? displayNumber(drag.insertBefore) : null;
        return `${before ?? '·'} | ${after ?? '·'}`;
      })()
    : '';
  const insertMarker = (index: number) =>
    drag && drag.insertBefore === index
      ? 'is-insert-before'
      : drag && drag.insertBefore === slides.length && index === slides.length - 1
        ? 'is-insert-after'
        : '';
  const ghostLabel = drag
    ? `${drag.indices.slice(0, 4).map((value) => displayNumber(value) ?? value + 1).join('、')}${
        drag.indices.length > 4 ? '…' : ''
      }`
    : '';

  const chapterHeader = (group: (typeof groups)[number]) => {
    const folded = activeChapterFolds.includes(group.chapterIndex);
    const foldable = group.chapter.headingRange !== null;
    return (
      <button
        type="button"
        className="slide-chapter-toggle"
        disabled={!foldable}
        onClick={() => foldable && onToggleChapter?.(group.chapterIndex)}
        title={group.chapter.title || t('slides.chapterUngrouped')}
      >
        {foldable && <Icon name={folded ? 'chevronDown' : 'chevronUp'} size={13} />}
        <span className="slide-chapter-title">
          {group.chapter.title || t('slides.chapterUngrouped')}
        </span>
        <span className="slide-chapter-count">{group.indices.length}</span>
      </button>
    );
  };

  const toggleAllChapters = () => {
    const all = groups
      .filter((group) => group.chapter.headingRange !== null)
      .map((group) => group.chapterIndex);
    const shouldCollapse = activeChapterFolds.length === 0;
    all.forEach((chapterIndex) => {
      if (activeChapterFolds.includes(chapterIndex) !== shouldCollapse) {
        onToggleChapter?.(chapterIndex);
      }
    });
  };

  const hiddenButton = (index: number) =>
    onToggleHidden ? (
      <button
        type="button"
        className="slide-item-action"
        title={isHidden(index) ? t('slides.showTitle') : t('slides.hideTitle')}
        aria-label={isHidden(index) ? t('slides.showTitle') : t('slides.hideTitle')}
        onClick={(event) => {
          event.stopPropagation();
          hideNow();
          onToggleHidden(index);
        }}
      >
        <Icon name={isHidden(index) ? 'eyeOff' : 'eye'} size={13} />
      </button>
    ) : null;

  return (
    <aside className="slide-list">
      <div className="slide-list-head">
        <div className="slide-list-head-row">
          <span>{t('slides.title', { count: slides.length })}</span>
          <div className="slide-list-mode-switch" title={t('slides.modeTitle')}>
            <IconButton
              name="list"
              size={13}
              title={t('slides.modeSingle')}
              active={viewMode === 'single'}
              onClick={() => {
                setViewMode('single');
                setSelected([]);
              }}
            />
            <IconButton
              name="grid"
              size={13}
              title={t('slides.modeGalaxy')}
              active={viewMode === 'galaxy'}
              onClick={() => setViewMode('galaxy')}
            />
          </div>
        </div>
        <div className="slide-list-options">
          <label className="slide-list-option" title={t('slides.numberWithHiddenTitle')}>
            <input
              type="checkbox"
              checked={numberWithHidden}
              onChange={(event) => setNumberWithHidden(event.target.checked)}
            />
            <span>{t('slides.numberWithHidden')}</span>
          </label>
          {viewMode === 'galaxy' && onLinkWithEditorChange && (
            <label className="slide-list-option" title={t('slides.foldLinkTitle')}>
              <input
                type="checkbox"
                checked={linkWithEditor}
                onChange={(event) => onLinkWithEditorChange(event.target.checked)}
              />
              <span>{t('slides.foldLink')}</span>
            </label>
          )}
        </div>
        {(viewMode === 'galaxy' || groups.length > 1) && (
          <div className="slide-list-fold-row">
            {groups.some((group) => group.chapter.headingRange !== null) && (
              <button type="button" className="slide-list-mini-btn" onClick={toggleAllChapters}>
                {t(activeChapterFolds.length === 0 ? 'slides.collapseAll' : 'slides.expandAll')}
              </button>
            )}
            {viewMode === 'galaxy' && selected.length > 0 && (
              <>
                <button
                  type="button"
                  className="slide-list-mini-btn"
                  onClick={() => setSelected([])}
                >
                  {t('slides.clearSelection')}
                </button>
                {(onDelete || onDeleteMany) && (
                  <button
                    type="button"
                    className="slide-list-mini-btn is-danger"
                    onClick={() => deleteIndices(selected)}
                  >
                    {t('slides.deleteTitle')}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {viewMode === 'single' ? (
        <ol
          className="slide-list-items"
          onScroll={() => {
            if (hover) hideNow();
          }}
        >
          {groups.map((group) => {
            const folded = activeChapterFolds.includes(group.chapterIndex);
            return (
              <li key={`chapter-${group.chapterIndex}`} className="slide-chapter-row">
                {chapterHeader(group)}
                {!folded && (
                  <ol className="slide-chapter-items">
                    {group.indices.map((index) => {
                      const slide = slides[index];
                      const hidden = isHidden(index);
                      return (
                        <li
                          key={`${slide.index}-${index}`}
                          data-slide-index={index}
                          {...dragHandlers(index)}
                          data-insert-label={insertMarker(index) ? insertLabel : undefined}
                          className={[
                            'slide-list-row',
                            hidden ? 'is-hidden' : '',
                            drag && drag.indices.includes(index) ? 'is-dragging' : '',
                            insertMarker(index),
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          onClick={(event) => {
                            // 拖拽在 pointerdown 上做了指针捕获，click 会被重定向到行容器，
                            // 因此统一在行上处理选择，忽略行内操作按钮。
                            if ((event.target as HTMLElement).closest('.slide-item-actions')) return;
                            hideNow();
                            handleCardClick(index, event);
                          }}
                        >
                          <div className="slide-item-row">
                            <button
                              type="button"
                              ref={(element) => {
                                itemRefs.current[index] = element;
                              }}
                              className={[
                                'slide-item',
                                index === current ? 'active' : '',
                                hidden ? 'is-hidden' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              onMouseEnter={(event) => showPreview(index, event.currentTarget)}
                              onMouseLeave={scheduleHide}
                              onFocus={hideNow}
                            >
                              <span className="slide-item-no">{displayNumber(index) ?? '—'}</span>
                              <span className="slide-item-title">
                                {getSlideTitle(slide) || t('slides.untitled')}
                              </span>
                              {hidden && (
                                <span className="slide-hidden-badge">
                                  {t('slides.hiddenBadge')}
                                </span>
                              )}
                            </button>
                            {(onDuplicate || onDelete || onToggleHidden) && (
                              <span className="slide-item-actions">
                                {hiddenButton(index)}
                                {onDuplicate && (
                                  <button
                                    type="button"
                                    className="slide-item-action"
                                    title={t('slides.duplicateTitle')}
                                    aria-label={t('slides.duplicateTitle')}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      hideNow();
                                      onDuplicate(index);
                                    }}
                                  >
                                    <Icon name="duplicate" size={13} />
                                  </button>
                                )}
                                {onDelete && (
                                  <button
                                    type="button"
                                    className="slide-item-action slide-item-action-danger"
                                    title={t('slides.deleteTitle')}
                                    aria-label={t('slides.deleteTitle')}
                                    disabled={slides.length <= 1}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      hideNow();
                                      deleteIndices([index]);
                                    }}
                                  >
                                    <Icon name="close" size={13} />
                                  </button>
                                )}
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <div
          className="slide-list-items galaxy-scroll"
          onScroll={() => {
            if (hover) hideNow();
          }}
        >
          {groups.map((group) => {
            const folded = activeChapterFolds.includes(group.chapterIndex);
            return (
              <section key={`chapter-${group.chapterIndex}`} className="galaxy-section">
                <div className="slide-chapter-row">{chapterHeader(group)}</div>
                {!folded && (
                  <div className="galaxy-grid">
                    {group.indices.map((index) => {
                      const slide = slides[index];
                      const hidden = isHidden(index);
                      return (
                        <div
                          key={`${slide.index}-${index}`}
                          data-slide-index={index}
                          {...dragHandlers(index)}
                          data-insert-label={insertMarker(index) ? insertLabel : undefined}
                          className={[
                            'galaxy-card',
                            index === current ? 'is-current' : '',
                            selected.includes(index) ? 'is-selected' : '',
                            hidden ? 'is-hidden' : '',
                            drag && drag.indices.includes(index) ? 'is-dragging' : '',
                            insertMarker(index),
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          onClick={(event) => {
                            if ((event.target as HTMLElement).closest('.galaxy-card-actions')) return;
                            hideNow();
                            handleCardClick(index, event);
                          }}
                          onMouseEnter={(event) => showPreview(index, event.currentTarget)}
                          onMouseLeave={scheduleHide}
                        >
                          <div
                            className="galaxy-card-stage"
                            style={{ aspectRatio: `${slideSize.w} / ${slideSize.h}` }}
                          >
                            <GalaxyThumb
                              index={index}
                              slide={slide}
                              layout={layout}
                              slideSize={slideSize}
                              resolveImageSrc={resolveImageSrc}
                              theme={theme}
                              font={font}
                            />
                            {hidden && (
                              <span className="galaxy-hidden-badge">
                                {t('slides.hiddenBadge')}
                              </span>
                            )}
                          </div>
                          <div className="galaxy-card-foot">
                            <span className="galaxy-card-no">{displayNumber(index) ?? '—'}</span>
                            <span className="galaxy-card-title">
                              {getSlideTitle(slide) || t('slides.untitled')}
                            </span>
                          </div>
                          <div className="galaxy-card-actions">
                            {hiddenButton(index)}
                            {onDuplicate && (
                              <button
                                type="button"
                                className="slide-item-action"
                                title={t('slides.duplicateTitle')}
                                aria-label={t('slides.duplicateTitle')}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  hideNow();
                                  onDuplicate(index);
                                }}
                              >
                                <Icon name="duplicate" size={13} />
                              </button>
                            )}
                            {onDelete && (
                              <button
                                type="button"
                                className="slide-item-action slide-item-action-danger"
                                title={t('slides.deleteTitle')}
                                aria-label={t('slides.deleteTitle')}
                                disabled={slides.length <= 1}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  hideNow();
                                  deleteIndices([index]);
                                }}
                              >
                                <Icon name="close" size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {hover && hoverSlide
        ? createPortal(
            <div
              className="slide-hover-preview"
              style={{
                left: hover.left,
                top: hover.top,
                width: hover.width,
                height: hover.height,
              }}
              aria-hidden="true"
            >
              <SlideStage
                slide={hoverSlide}
                size={slideSize}
                patch={layout.slides[String(hover.index)]}
                resolveImageSrc={resolveImageSrc}
                theme={theme}
                font={font}
              />
            </div>,
            document.body,
          )
        : null}
      {drag
        ? createPortal(
            <div
              ref={ghostRef}
              className="slide-drag-ghost"
              style={{
                transform: `translate3d(${drag.origin.x + 14}px, ${drag.origin.y + 12}px, 0)`,
              }}
              aria-hidden="true"
            >
              <DragGhost
                indices={drag.indices}
                label={ghostLabel}
                slides={slides}
                layout={layout}
                slideSize={slideSize}
                resolveImageSrc={resolveImageSrc}
                theme={theme}
                font={font}
              />
            </div>,
            document.body,
          )
        : null}
    </aside>
  );
}
