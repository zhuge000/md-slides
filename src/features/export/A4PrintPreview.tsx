import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Icon } from '@/components/Icon';
import { useI18n } from '@/i18n';
import { A4_HEIGHT_PX, A4_WIDTH_PX, a4SheetCss, type A4PrintDocument } from './a4Print';

interface A4PrintPreviewProps {
  document: A4PrintDocument | null;
  loading: boolean;
  page: number;
  onPageChange: (page: number) => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;

interface ZoomAnchor {
  clientX: number;
  clientY: number;
  lx: number;
  ly: number;
}

/** A4 打印实时预览：与导出使用同一份分页 HTML 与样式 */
export function A4PrintPreview({
  document,
  loading,
  page,
  onPageChange,
}: A4PrintPreviewProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const zoomRef = useRef(1);
  const scaleRef = useRef(0.42);
  const [autoScale, setAutoScale] = useState(0.42);
  const [zoom, setZoom] = useState(1);
  const [panning, setPanning] = useState(false);
  const scale = autoScale * zoom;
  zoomRef.current = zoom;
  scaleRef.current = scale;
  const total = document?.pages.length ?? 0;
  const safePage = Math.min(Math.max(0, page), Math.max(0, total - 1));
  const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => {
      const width = viewport.clientWidth - 32;
      const height = viewport.clientHeight - 32;
      if (width <= 0 || height <= 0) return;
      setAutoScale((previous) => {
        const next = Math.min(0.6, width / A4_WIDTH_PX, height / A4_HEIGHT_PX);
        return Math.abs(previous - next) < 0.0005 ? previous : next;
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  // 滚轮以鼠标为中心缩放，原生监听才能 preventDefault（React onWheel 为 passive）
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const frame = viewport.querySelector<HTMLElement>('.a4-preview-frame');
      if (!frame) return;
      const rect = frame.getBoundingClientRect();
      const nextZoom = clampZoom(zoomRef.current * Math.exp(-event.deltaY * 0.0015));
      if (Math.abs(nextZoom - zoomRef.current) < 0.0001) {
        anchorRef.current = null;
        return;
      }
      anchorRef.current = {
        clientX: event.clientX,
        clientY: event.clientY,
        lx: (event.clientX - rect.left) / scaleRef.current,
        ly: (event.clientY - rect.top) / scaleRef.current,
      };
      setZoom(nextZoom);
    };
    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, []);

  // 缩放后保持鼠标所指页面位置不动；按钮缩放时维持页面居中
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const frame = viewport?.querySelector<HTMLElement>('.a4-preview-frame');
    if (!viewport || !frame) return;
    const raf = requestAnimationFrame(() => {
      const frameRect = frame.getBoundingClientRect();
      const anchor = anchorRef.current;
      if (anchor) {
        viewport.scrollLeft += frameRect.left - (anchor.clientX - anchor.lx * scale);
        viewport.scrollTop += frameRect.top - (anchor.clientY - anchor.ly * scale);
        anchorRef.current = null;
        return;
      }
      const viewportRect = viewport.getBoundingClientRect();
      viewport.scrollLeft +=
        frameRect.left + frameRect.width / 2 - (viewportRect.left + viewport.clientWidth / 2);
      viewport.scrollTop +=
        frameRect.top + frameRect.height / 2 - (viewportRect.top + viewport.clientHeight / 2);
    });
    return () => cancelAnimationFrame(raf);
  }, [scale, safePage]);

  /** 按住页面任意位置拖动查看局部 */
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const viewport = event.currentTarget;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = viewport.scrollLeft;
    const startTop = viewport.scrollTop;
    setPanning(true);
    const handleMove = (moveEvent: PointerEvent) => {
      viewport.scrollLeft = startLeft - (moveEvent.clientX - startX);
      viewport.scrollTop = startTop - (moveEvent.clientY - startY);
    };
    const handleUp = () => {
      setPanning(false);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  return (
    <div className="a4-preview-pane">
      <style>{document?.css ?? a4SheetCss()}</style>
      <div className="a4-preview-head">
        <strong>{t('a4.title')}</strong>
        <span className="a4-preview-hint">{t('a4.hint')}</span>
        <div className="a4-zoom-controls">
          <button
            type="button"
            title={t('a4.zoomOut')}
            aria-label={t('a4.zoomOut')}
            disabled={zoom <= MIN_ZOOM}
            onClick={() => {
              anchorRef.current = null;
              setZoom((value) => clampZoom(+(value - 0.25).toFixed(2)));
            }}
          >
            −
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            title={t('a4.zoomIn')}
            aria-label={t('a4.zoomIn')}
            disabled={zoom >= MAX_ZOOM}
            onClick={() => {
              anchorRef.current = null;
              setZoom((value) => clampZoom(+(value + 0.25).toFixed(2)));
            }}
          >
            +
          </button>
          <button
            type="button"
            title={t('a4.zoomReset')}
            aria-label={t('a4.zoomReset')}
            onClick={() => {
              anchorRef.current = null;
              setZoom(1);
            }}
          >
            <Icon name="fitWidth" size={13} />
          </button>
        </div>
      </div>
      <div
        className={`a4-preview-viewport${panning ? ' is-panning' : ''}`}
        ref={viewportRef}
        onPointerDown={handlePointerDown}
      >
        {loading ? (
          <div className="a4-preview-status">{t('a4.preparing')}</div>
        ) : total === 0 ? (
          <div className="a4-preview-status">{t('a4.empty')}</div>
        ) : (
          <div
            className="a4-preview-frame"
            style={{ width: A4_WIDTH_PX * scale, height: A4_HEIGHT_PX * scale }}
          >
            <div
              className="a4-print-sheet"
              style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
              dangerouslySetInnerHTML={{ __html: document?.pages[safePage] ?? '' }}
            />
          </div>
        )}
      </div>
      <div className="a4-preview-foot">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={safePage <= 0}
          onClick={() => onPageChange(safePage - 1)}
        >
          {t('common.prevPage')}
        </button>
        <span className="a4-preview-page">
          {t('a4.page', { index: safePage + 1, total: Math.max(1, total) })}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={safePage >= total - 1}
          onClick={() => onPageChange(safePage + 1)}
        >
          {t('common.nextPage')}
        </button>
      </div>
    </div>
  );
}
