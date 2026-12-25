import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/Icon';
import { getSlideTitle, type ParsedSlide } from '@/core/markdown/parseDeck';
import { useI18n } from '@/i18n';
import type { LayoutPatch, SlideSize } from '@/core/model/types';
import { SlideStage } from '@/renderer/stage/SlideStage';
import { confirmAction } from '@/services/project';

interface SlideListProps {
  slides: ParsedSlide[];
  current: number;
  layout: LayoutPatch;
  slideSize: SlideSize;
  resolveImageSrc?: (src: string) => string;
  onSelect: (index: number) => void;
  /** 文稿主题与字体（悬浮预览与画布一致） */
  theme?: string;
  font?: string;
  /** 拖拽排序 / 复制 / 删除 */
  onReorder?: (from: number, to: number) => void;
  onDuplicate?: (index: number) => void;
  onDelete?: (index: number) => void;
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

/** 左侧页面列表 */
export function SlideList({
  slides,
  current,
  layout,
  slideSize,
  resolveImageSrc,
  onSelect,
  theme,
  font,
  onReorder,
  onDuplicate,
  onDelete,
}: SlideListProps) {
  const { t } = useI18n();
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hideTimerRef = useRef<number | null>(null);
  const [hover, setHover] = useState<HoverPreview | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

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

  const showPreview = (index: number, element: HTMLButtonElement) => {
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

  return (
    <aside className="slide-list">
      <div className="slide-list-head">{t('slides.title', { count: slides.length })}</div>
      <ol
        className="slide-list-items"
        onScroll={() => {
          if (hover) hideNow();
        }}
      >
        {slides.map((slide, index) => (
          <li
            key={`${slide.index}-${index}`}
            draggable={Boolean(onReorder)}
            className={[
              'slide-list-row',
              dragIndex === index ? 'is-dragging' : '',
              overIndex === index && dragIndex !== null && dragIndex !== index ? 'is-drop-target' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onDragStart={(event) => {
              if (!onReorder) return;
              setDragIndex(index);
              hideNow();
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', String(index));
            }}
            onDragOver={(event) => {
              if (!onReorder || dragIndex === null) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              if (overIndex !== index) setOverIndex(index);
            }}
            onDrop={(event) => {
              if (!onReorder) return;
              event.preventDefault();
              const raw = dragIndex ?? Number(event.dataTransfer.getData('text/plain'));
              setDragIndex(null);
              setOverIndex(null);
              if (Number.isInteger(raw) && raw !== index) onReorder(raw, index);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
          >
            <div className="slide-item-row">
              <button
                type="button"
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                className={index === current ? 'slide-item active' : 'slide-item'}
                onClick={() => {
                  hideNow();
                  onSelect(index);
                }}
                onMouseEnter={(event) => showPreview(index, event.currentTarget)}
                onMouseLeave={scheduleHide}
                onFocus={hideNow}
              >
                <span className="slide-item-no">{index + 1}</span>
                <span className="slide-item-title">
                  {getSlideTitle(slide) || t('slides.untitled')}
                </span>
              </button>
              {(onDuplicate || onDelete) && (
                <span className="slide-item-actions">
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
                        void confirmAction(
                          t('slides.deleteConfirm', { index: index + 1 }),
                          t('slides.deleteTitle'),
                        ).then((confirmed) => {
                          if (confirmed) onDelete(index);
                        });
                      }}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  )}
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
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
    </aside>
  );
}
