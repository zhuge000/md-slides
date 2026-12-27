import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { getImageBaseBox } from '@/core/layout/imageCrop';
import type { ImageElement, ImageCrop, SlideElement, SlideSize } from '@/core/model/types';
import { useI18n } from '@/i18n';

export interface FlowImageTarget {
  key: string;
  blockId: string;
  ordinal: number;
  src: string;
  alt: string;
  occurrence: number;
}

export interface OverlayRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TableBlockTarget {
  blockId: string;
  /** 块类型：table/video 支持移动+缩放，mermaid 按比例缩放，content 仅用于点击选中高亮 */
  /** block：引用/代码等普通块，可拖动与缩放；content：仅点击选中高亮 */
  kind?: 'table' | 'mermaid' | 'video' | 'block' | 'content';
  /** 同一块内的视频数；大于 1 时只能整块移动 */
  videoCount?: number;
  /** 已冻结的块坐标；未冻结时由覆盖层测量 Markdown 流式位置 */
  box?: OverlayRect;
}

interface SlideElementOverlayProps {
  size: SlideSize;
  /** 当前画布显示缩放比例 */
  scale: number;
  elements: SlideElement[];
  /** 当前页可直接拖入布局的 Markdown 图片块 */
  flowImages?: FlowImageTarget[];
  /** 当前页可移动/缩放的 Markdown 表格块（内容仍来自 md） */
  tableBlocks?: TableBlockTarget[];
  selectedId: string | null;
  selectedIds?: string[];
  selectedTableId?: string | null;
  cropElementId?: string | null;
  /** 裁切编辑中的归一化裁切区域（相对完整原图） */
  cropDraft?: ImageCrop;
  onSelect: (id: string | null) => void;
  onToggleSelect?: (id: string) => void;
  onSelectTable?: (blockId: string | null) => void;
  onChange: (id: string, element: SlideElement) => void;
  onChangeCrop?: (id: string, crop: ImageCrop) => void;
  /** 把 Markdown 图片转为自由图片元素，返回创建（或已存在）的元素 */
  onPromoteFlowImage?: (
    blockId: string,
    rect: OverlayRect,
    src: string,
    occurrence: number,
  ) => SlideElement | null;
  /** 首次点击/拖动流式表格时固化整页坐标，保证其他块不发生重排 */
  onFreezeTable?: (blockId: string, allRects: Record<string, OverlayRect>) => void;
  /** 更新表格块在 layout boxes 中的坐标和尺寸 */
  onChangeTableBox?: (blockId: string, rect: OverlayRect) => void;
  /** 一次拖动/缩放/旋转手势开始与结束（用于合并为一步布局历史） */
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  /** 双击 Markdown 内容块，打开画布改字回写 */
  onDoubleClickBlock?: (blockId: string) => void;
}

type BoxElement = Extract<SlideElement, { type: 'shape' | 'text' | 'image' | 'table' }>;
type LineElement = Extract<SlideElement, { type: 'arrow' | 'divider' }>;
type Corner = { key: string; sx: -1 | 1; sy: -1 | 1; cursor: string };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const CORNERS: Corner[] = [
  { key: 'nw', sx: -1, sy: -1, cursor: 'nwse-resize' },
  { key: 'ne', sx: 1, sy: -1, cursor: 'nesw-resize' },
  { key: 'sw', sx: -1, sy: 1, cursor: 'nesw-resize' },
  { key: 'se', sx: 1, sy: 1, cursor: 'nwse-resize' },
];

function isBoxElement(element: SlideElement): element is BoxElement {
  return (
    element.type === 'shape' ||
    element.type === 'text' ||
    element.type === 'image' ||
    element.type === 'table'
  );
}

function isLineElement(element: SlideElement): element is LineElement {
  return element.type === 'arrow' || element.type === 'divider';
}

function round(value: number): number {
  return Math.round(value);
}

/** 视频中央播放/暂停按钮：仅用于预览，不进入导出；点击不触发块拖动 */
function VideoPlayToggle({
  blockId,
  rect,
  rootRef,
}: {
  blockId: string;
  rect: OverlayRect;
  rootRef: RefObject<HTMLDivElement | null>;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const parent = rootRef.current?.parentElement;
    const video = parent?.querySelector<HTMLVideoElement>(`[data-block-id="${blockId}"] video`) ?? null;
    videoRef.current = video;
    if (!video) return;
    const sync = () => setPlaying(!video.paused && !video.ended);
    sync();
    video.addEventListener('play', sync);
    video.addEventListener('pause', sync);
    video.addEventListener('ended', sync);
    return () => {
      video.removeEventListener('play', sync);
      video.removeEventListener('pause', sync);
      video.removeEventListener('ended', sync);
    };
  });

  const size = Math.min(56, Math.max(28, Math.min(rect.w, rect.h) * 0.24));
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      setPlaying(true);
      void video.play().catch(() => setPlaying(false));
    } else {
      setPlaying(false);
      video.pause();
    }
  };

  return (
    <button
      type="button"
      className={`video-play-toggle${playing ? ' is-playing' : ''}`}
      style={{
        left: rect.w / 2 - size / 2,
        top: rect.h / 2 - size / 2,
        width: size,
        height: size,
        fontSize: size * 0.38,
      }}
      title={playing ? '暂停' : '播放'}
      aria-label={playing ? '暂停' : '播放'}
      onPointerDown={onPointerDown}
    >
      {playing ? '❚❚' : '▶'}
    </button>
  );
}

function sameRects(a: Record<string, OverlayRect>, b: Record<string, OverlayRect>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => {
    const left = a[key];
    const right = b[key];
    if (!right) return false;
    return left.x === right.x && left.y === right.y && left.w === right.w && left.h === right.h;
  });
}

/**
 * 预览画布上的元素交互层：点击选中、拖拽移动、角点缩放、旋转、线条端点调整，
 * 以及把 Markdown 图片块拖成自由图片元素。
 * 覆盖层位于 stage-scale 内部，坐标与逻辑画布一致，自动跟随缩放。
 */
export function SlideElementOverlay({
  size,
  scale,
  elements,
  flowImages = [],
  tableBlocks = [],
  selectedId,
  selectedIds,
  selectedTableId = null,
  cropElementId = null,
  cropDraft,
  onSelect,
  onToggleSelect,
  onSelectTable,
  onChange,
  onChangeCrop,
  onPromoteFlowImage,
  onFreezeTable,
  onChangeTableBox,
  onGestureStart,
  onGestureEnd,
  onDoubleClickBlock,
}: SlideElementOverlayProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  const textEditorRef = useRef<HTMLTextAreaElement>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [flowRects, setFlowRects] = useState<Record<string, OverlayRect>>({});
  const [flowTableRects, setFlowTableRects] = useState<Record<string, OverlayRect>>({});
  const flowKey = flowImages.map((image) => image.key).join('|');

  useEffect(() => {
    if (!editingTextId) return;
    const editor = textEditorRef.current;
    if (editor) {
      editor.focus();
      editor.select();
    }
  }, [editingTextId]);

  useEffect(() => {
    if (editingTextId && !elements.some((element) => element.id === editingTextId)) {
      setEditingTextId(null);
      onGestureEnd?.();
    }
  }, [editingTextId, elements, onGestureEnd]);

  const stopEditingText = () => {
    if (editingTextId === null) return;
    setEditingTextId(null);
    onGestureEnd?.();
  };
  const flowTableKey = tableBlocks
    .filter((target) => !target.box || target.kind === 'mermaid')
    .map((target) => target.blockId)
    .join('|');

  useLayoutEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent) return;

    const measure = () => {
      const rootRect = root.getBoundingClientRect();
      if (rootRect.width <= 0) return;
      const currentScale = rootRect.width / size.w;
      const next: Record<string, OverlayRect> = {};
      for (const target of flowImages) {
        const blockEl = parent.querySelector<HTMLElement>(`[data-block-id="${target.blockId}"]`);
        if (!blockEl || blockEl.closest('.block-hidden')) continue;
        const img = blockEl.querySelectorAll('img')[target.ordinal];
        if (!img || img.classList.contains('md-image-hidden')) continue;
        const rect = img.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        next[target.key] = {
          x: (rect.left - rootRect.left) / currentScale,
          y: (rect.top - rootRect.top) / currentScale,
          w: rect.width / currentScale,
          h: rect.height / currentScale,
        };
      }
      setFlowRects((previous) => (sameRects(previous, next) ? previous : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    const images = Array.from(parent.querySelectorAll('img'));
    images.forEach((img) => {
      observer.observe(img);
      img.addEventListener('load', measure);
      img.addEventListener('error', measure);
    });
    return () => {
      observer.disconnect();
      images.forEach((img) => {
        img.removeEventListener('load', measure);
        img.removeEventListener('error', measure);
      });
    };
  }, [flowKey, scale, size.w, flowImages]);

  // 测量尚未冻结的 Markdown 表格块，命中层与真实渲染位置对齐
  useLayoutEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent || flowTableKey === '') {
      setFlowTableRects((previous) => (Object.keys(previous).length === 0 ? previous : {}));
      return;
    }

    const measure = () => {
      const rootRect = root.getBoundingClientRect();
      if (rootRect.width <= 0) return;
      const currentScale = rootRect.width / size.w;
      const next: Record<string, OverlayRect> = {};
      for (const target of tableBlocks) {
        if (target.box && target.kind !== 'mermaid') continue;
        const blockEl = parent.querySelector<HTMLElement>(`[data-block-id="${target.blockId}"]`);
        if (!blockEl || blockEl.closest('.block-hidden')) continue;
        const host = blockEl.closest<HTMLElement>('.frozen-block') ?? blockEl;
        const rect =
          target.kind === 'mermaid'
            ? mermaidContentRect(blockEl, host)
            : target.kind === 'video'
              ? videoContentRect(blockEl, host)
              : host.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        next[target.blockId] = {
          x: (rect.left - rootRect.left) / currentScale,
          y: (rect.top - rootRect.top) / currentScale,
          w: rect.width / currentScale,
          h: rect.height / currentScale,
        };
      }
      setFlowTableRects((previous) => (sameRects(previous, next) ? previous : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    const cleanups: Array<() => void> = [];
    observer.observe(parent);
    for (const target of tableBlocks) {
      if (target.box && target.kind !== 'mermaid') continue;
      const blockEl = parent.querySelector<HTMLElement>(`[data-block-id="${target.blockId}"]`);
      if (!blockEl) continue;
      observer.observe(blockEl);
      if (target.kind === 'mermaid') {
        const contentEl = blockEl.querySelector<HTMLElement>('.mermaid-diagram');
        if (contentEl) observer.observe(contentEl);
      }
      if (target.kind === 'video') {
        const video = blockEl.querySelector<HTMLVideoElement>('video');
        if (video) {
          observer.observe(video);
          video.addEventListener('loadedmetadata', measure);
          cleanups.push(() => video.removeEventListener('loadedmetadata', measure));
        }
      }
    }
    return () => {
      observer.disconnect();
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [flowTableKey, scale, size.w, size.h, tableBlocks]);

  /** Mermaid 块按实际 SVG 图形范围计算，避免整块宽度带来的左右空白 */
  function mermaidContentRect(
    blockEl: HTMLElement,
    host: HTMLElement,
  ): DOMRect {
    const svg = blockEl.querySelector<SVGElement>('.mermaid-diagram svg');
    if (svg) return svg.getBoundingClientRect();
    const diagram = blockEl.querySelector<HTMLElement>('.mermaid-diagram');
    if (diagram) return diagram.getBoundingClientRect();
    return host.getBoundingClientRect();
  }

  /** 单个视频按 <video> 实际显示范围计算；同段落多个视频按整块计算，保证每个视频都能被拖动 */
  function videoContentRect(blockEl: HTMLElement, host: HTMLElement): DOMRect {
    const videos = blockEl.querySelectorAll<HTMLVideoElement>('video');
    return videos.length === 1 ? videos[0].getBoundingClientRect() : host.getBoundingClientRect();
  }

  const tableRect = (target: TableBlockTarget): OverlayRect | undefined => {
    if (target.kind === 'mermaid') {
      return flowTableRects[target.blockId] ?? target.box;
    }
    return target.box ?? flowTableRects[target.blockId];
  };

  const measureAllBlocks = (): Record<string, OverlayRect> => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent) return {};
    const rootRect = root.getBoundingClientRect();
    if (rootRect.width <= 0) return {};
    const currentScale = rootRect.width / size.w;
    const next: Record<string, OverlayRect> = {};
    parent.querySelectorAll<HTMLElement>('.slide-content [data-block-id]').forEach((blockEl) => {
      const blockId = blockEl.dataset.blockId;
      if (!blockId) return;
      const host = blockEl.closest<HTMLElement>('.frozen-block') ?? blockEl;
      const rect = blockEl.classList.contains('block-mermaid')
        ? mermaidContentRect(blockEl, host)
        : blockEl.querySelector('video')
          ? videoContentRect(blockEl, host)
          : host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      next[blockId] = {
        x: (rect.left - rootRect.left) / currentScale,
        y: (rect.top - rootRect.top) / currentScale,
        w: rect.width / currentScale,
        h: rect.height / currentScale,
      };
    });
    return next;
  };

  const toLogicalPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return { x: 0, y: 0 };
    const currentScale = rect.width / size.w;
    return { x: (clientX - rect.left) / currentScale, y: (clientY - rect.top) / currentScale };
  };

  const startGesture = (
    event: ReactPointerEvent,
    onMove: (point: { x: number; y: number }, dx: number, dy: number) => void,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    onGestureStart?.();
    const startPoint = toLogicalPoint(event.clientX, event.clientY);
    const handleMove = (moveEvent: PointerEvent) => {
      const point = toLogicalPoint(moveEvent.clientX, moveEvent.clientY);
      onMove(point, point.x - startPoint.x, point.y - startPoint.y);
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      onGestureEnd?.();
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const moveElementBy = (element: SlideElement, dx: number, dy: number): SlideElement => {
    if (isBoxElement(element)) {
      return { ...element, x: round(element.x + dx), y: round(element.y + dy) };
    }
    return {
      ...element,
      from: [round(element.from[0] + dx), round(element.from[1] + dy)],
      to: [round(element.to[0] + dx), round(element.to[1] + dy)],
    };
  };

  const beginMove = (event: ReactPointerEvent, element: SlideElement) => {
    event.preventDefault();
    event.stopPropagation();
    onSelect(element.id);
    const start = element;
    startGesture(event, (_point, dx, dy) => {
      onChange(start.id, moveElementBy(start, dx, dy));
    });
  };

  const beginMultiMove = (event: ReactPointerEvent, group: SlideElement[]) => {
    event.preventDefault();
    event.stopPropagation();
    const starts = group;
    startGesture(event, (_point, dx, dy) => {
      for (const start of starts) {
        onChange(start.id, moveElementBy(start, dx, dy));
      }
    });
  };

  const beginElementPointerDown = (event: ReactPointerEvent, element: SlideElement) => {
    if (editingTextId !== null) stopEditingText();
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      event.preventDefault();
      event.stopPropagation();
      onToggleSelect?.(element.id);
      return;
    }
    const active = selectedIds ?? (selectedId ? [selectedId] : []);
    if (active.length > 1 && active.includes(element.id)) {
      beginMultiMove(
        event,
        elements.filter((candidate) => active.includes(candidate.id)),
      );
      return;
    }
    beginMove(event, element);
  };

  const beginCropResize = (
    event: ReactPointerEvent,
    element: ImageElement,
    corner: Corner,
  ) => {
    if (!onChangeCrop) return;
    event.preventDefault();
    event.stopPropagation();
    const start: ImageCrop =
      cropDraft ?? element.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const base = getImageBaseBox(element);
    const minW = Math.min(0.9, 32 / Math.max(1, base.w));
    const minH = Math.min(0.9, 32 / Math.max(1, base.h));
    startGesture(event, (_point, dx, dy) => {
      const normDx = dx / Math.max(1, base.w);
      const normDy = dy / Math.max(1, base.h);
      let x0 = start.x;
      let y0 = start.y;
      let x1 = start.x + start.w;
      let y1 = start.y + start.h;
      if (corner.sx < 0) x0 = clamp(x0 + normDx, 0, x1 - minW);
      else x1 = clamp(x1 + normDx, x0 + minW, 1);
      if (corner.sy < 0) y0 = clamp(y0 + normDy, 0, y1 - minH);
      else y1 = clamp(y1 + normDy, y0 + minH, 1);
      onChangeCrop(element.id, {
        x: clamp(x0, 0, 1),
        y: clamp(y0, 0, 1),
        w: clamp(x1 - x0, minW, 1),
        h: clamp(y1 - y0, minH, 1),
      });
    });
  };

  const beginFlowImageDrag = (
    event: ReactPointerEvent,
    target: FlowImageTarget,
    rect: OverlayRect,
  ) => {
    if (!onPromoteFlowImage) return;
    event.preventDefault();
    event.stopPropagation();
    onGestureStart?.();
    const promoted = onPromoteFlowImage(
      target.blockId,
      rect,
      target.src,
      target.occurrence,
    );
    if (!promoted) {
      onGestureEnd?.();
      return;
    }
    startGesture(event, (_point, dx, dy) => {
      if (!isBoxElement(promoted)) return;
      onChange(promoted.id, {
        ...promoted,
        x: round(promoted.x + dx),
        y: round(promoted.y + dy),
      });
    });
  };

  const beginTableDrag = (
    event: ReactPointerEvent,
    target: TableBlockTarget,
    rect: OverlayRect,
  ) => {
    if (!onSelectTable || !onFreezeTable || !onChangeTableBox) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(null);
    onSelectTable(target.blockId);
    // 普通内容块仅用于选中高亮，不参与拖动/冻结
    if (target.kind === 'content') return;
    onGestureStart?.();
    if (!target.box) {
      onFreezeTable(target.blockId, measureAllBlocks());
    }
    const start = rect;
    startGesture(event, (_point, dx, dy) => {
      onChangeTableBox(target.blockId, {
        x: round(start.x + dx),
        y: round(start.y + dy),
        w: round(start.w),
        h: round(start.h),
      });
    });
  };

  const beginTableResize = (
    event: ReactPointerEvent,
    target: TableBlockTarget,
    rect: OverlayRect,
    corner: Corner,
  ) => {
    if (!onChangeTableBox || !onFreezeTable) return;
    event.preventDefault();
    event.stopPropagation();
    if (!target.box) {
      onFreezeTable(target.blockId, measureAllBlocks());
    }
    const start = rect;
    const aspect = start.w / Math.max(1, start.h);
    startGesture(event, (_point, dx, dy) => {
      let nextW: number;
      let nextH: number;
      if (target.kind === 'mermaid' || target.kind === 'video') {
        // Mermaid / 视频按比例缩放，保持内容不变形
        const scale =
          1 + ((corner.sx * dx) / Math.max(1, start.w) + (corner.sy * dy) / Math.max(1, start.h)) / 2;
        nextW = Math.max(60, start.w * Math.max(0.1, scale));
        nextH = Math.max(36, nextW / aspect);
      } else {
        nextW = Math.max(40, start.w + corner.sx * dx);
        nextH = Math.max(24, start.h + corner.sy * dy);
      }
      const nextX = corner.sx < 0 ? start.x + (start.w - nextW) : start.x;
      const nextY = corner.sy < 0 ? start.y + (start.h - nextH) : start.y;
      onChangeTableBox(target.blockId, {
        x: round(nextX),
        y: round(nextY),
        w: round(nextW),
        h: round(nextH),
      });
    });
  };

  const beginResize = (event: ReactPointerEvent, element: BoxElement, corner: Corner) => {
    event.preventDefault();
    event.stopPropagation();
    const start = element;
    const rotation = start.rotation ?? 0;
    const radians = (rotation * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const centerX = start.x + start.w / 2;
    const centerY = start.y + start.h / 2;

    startGesture(event, (_point, dx, dy) => {
      // 将全局位移投影到元素自身旋转后的局部坐标
      const localDx = dx * cos + dy * sin;
      const localDy = -dx * sin + dy * cos;
      const nextW = Math.max(12, start.w + corner.sx * localDx);
      const nextH = Math.max(12, start.h + corner.sy * localDy);
      // 固定对角点，计算中心在局部坐标中的位移，再转回全局坐标
      const shiftLocalX = (corner.sx * (nextW - start.w)) / 2;
      const shiftLocalY = (corner.sy * (nextH - start.h)) / 2;
      const shiftX = shiftLocalX * cos - shiftLocalY * sin;
      const shiftY = shiftLocalX * sin + shiftLocalY * cos;
      const nextCenterX = centerX + shiftX;
      const nextCenterY = centerY + shiftY;
      onChange(start.id, {
        ...start,
        x: round(nextCenterX - nextW / 2),
        y: round(nextCenterY - nextH / 2),
        w: round(nextW),
        h: round(nextH),
      });
    });
  };

  const beginRotate = (event: ReactPointerEvent, element: BoxElement) => {
    event.preventDefault();
    event.stopPropagation();
    const start = element;
    const centerX = start.x + start.w / 2;
    const centerY = start.y + start.h / 2;
    const startRotation = start.rotation ?? 0;
    const startPoint = toLogicalPoint(event.clientX, event.clientY);
    const startAngle = (Math.atan2(startPoint.y - centerY, startPoint.x - centerX) * 180) / Math.PI;

    startGesture(event, (point) => {
      const currentAngle = (Math.atan2(point.y - centerY, point.x - centerX) * 180) / Math.PI;
      let delta = currentAngle - startAngle;
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;
      let nextRotation = startRotation + delta;
      nextRotation = ((((nextRotation + 180) % 360) + 360) % 360) - 180;
      onChange(start.id, { ...start, rotation: Math.round(nextRotation) });
    });
  };

  const beginEndpointDrag = (
    event: ReactPointerEvent,
    element: LineElement,
    endpoint: 'from' | 'to',
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const start = element;
    startGesture(event, (point) => {
      const nextPoint: [number, number] = [round(point.x), round(point.y)];
      onChange(
        start.id,
        endpoint === 'from'
          ? { ...start, from: nextPoint }
          : { ...start, to: nextPoint },
      );
    });
  };

  const activeSelectedIds = selectedIds ?? (selectedId ? [selectedId] : []);
  const singleSelectedId = activeSelectedIds.length === 1 ? activeSelectedIds[0] : null;
  const selected = singleSelectedId
    ? elements.find((element) => element.id === singleSelectedId) ?? null
    : null;
  const multiSelected =
    activeSelectedIds.length > 1
      ? elements.filter((element) => activeSelectedIds.includes(element.id))
      : [];
  const cropTarget =
    selected && selected.type === 'image' && selected.id === cropElementId ? selected : null;
  const editingTextElement =
    editingTextId !== null ? elements.find((element) => element.id === editingTextId) : undefined;
  const editingText = editingTextElement?.type === 'text' ? editingTextElement : null;
  const selectedTable =
    tableBlocks.find((target) => target.blockId === selectedTableId) ?? null;
  const selectedTableRect = selectedTable ? tableRect(selectedTable) : undefined;
  const ordered = [...elements].sort((a, b) => a.z - b.z);
  const handleSize = 10 / Math.max(scale, 0.05);
  const endpointSize = 12 / Math.max(scale, 0.05);
  const rotateOffset = 28 / Math.max(scale, 0.05);
  const half = handleSize / 2;
  const hairline = 1 / Math.max(scale, 0.05);

  return (
    <div
      ref={rootRef}
      className="element-overlay"
      style={{ width: size.w, height: size.h }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onSelect(null);
          onSelectTable?.(null);
        }
      }}
      onDoubleClick={(event) => {
        if (!onDoubleClickBlock) return;
        const parent = rootRef.current?.parentElement;
        if (!parent) return;
        const blocks = Array.from(
          parent.querySelectorAll<HTMLElement>('.slide-content [data-block-id]'),
        );
        for (let index = blocks.length - 1; index >= 0; index -= 1) {
          const blockEl = blocks[index];
          if (blockEl.closest('.block-hidden')) continue;
          const host = blockEl.closest<HTMLElement>('.frozen-block') ?? blockEl;
          const rect = host.getBoundingClientRect();
          if (
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom
          ) {
            const blockId = blockEl.dataset.blockId;
            if (blockId) {
              event.stopPropagation();
              onDoubleClickBlock(blockId);
            }
            break;
          }
        }
      }}
    >
      {/* Markdown 图片命中层：拖拽或点击即转为可自由摆放/旋转的图片元素 */}
      {flowImages.map((target) => {
        const rect = flowRects[target.key];
        if (!rect) return null;
        return (
          <div
            key={`flow-${target.key}`}
            className="element-hit-box flow-image-hit"
            title={t('tooltip.flowImage')}
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
            onPointerDown={(event) => beginFlowImageDrag(event, target, rect)}
          />
        );
      })}

      {/* Markdown 内容块命中层：内容仍来自 md，坐标仅存入 layout.boxes */}
      {tableBlocks.map((target) => {
        const rect = tableRect(target);
        if (!rect) return null;
        // 视频底部留出原生控制条（画布为逻辑坐标，控制条随舞台整体缩放）
        const hitHeight = target.kind === 'video' ? Math.max(12, rect.h - 48) : rect.h;
        return (
          <div
            key={`table-${target.blockId}`}
            className={[
              'element-hit-box',
              target.kind === 'content'
                ? 'content-block-hit'
                : target.kind === 'video'
                  ? target.box
                    ? 'video-block-hit'
                    : 'flow-video-hit'
                  : target.box
                    ? 'table-block-hit'
                    : 'flow-table-hit',
            ].join(' ')}
            title={
              target.kind === 'content'
                ? t('tooltip.animBlock')
                : target.kind === 'block'
                  ? t('tooltip.genericBlock')
                  : target.kind === 'mermaid'
                  ? t('tooltip.mermaidBlock')
                  : target.kind === 'video'
                    ? (target.videoCount ?? 1) > 1
                      ? t('tooltip.videoBlockMultiple')
                      : t('tooltip.videoBlock')
                    : t('tooltip.tableBlock')
            }
            style={{ left: rect.x, top: rect.y, width: rect.w, height: hitHeight }}
            onPointerDown={(event) => beginTableDrag(event, target, rect)}
          >
            {target.kind === 'video' && (target.videoCount ?? 1) <= 1 && (
              <VideoPlayToggle blockId={target.blockId} rect={rect} rootRef={rootRef} />
            )}
          </div>
        );
      })}

      {/* 线条元素命中层 */}
      <svg
        className="element-hit-svg"
        width={size.w}
        height={size.h}
        viewBox={`0 0 ${size.w} ${size.h}`}
      >
        {ordered.filter(isLineElement).map((element) => (
          <line
            key={`hit-${element.id}`}
            x1={element.from[0]}
            y1={element.from[1]}
            x2={element.to[0]}
            y2={element.to[1]}
            stroke="transparent"
            strokeWidth={16 / Math.max(scale, 0.05)}
            style={{ pointerEvents: 'stroke', cursor: 'move' }}
            onPointerDown={(event) => beginElementPointerDown(event, element)}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        ))}
      </svg>

      {/* 盒型元素命中层 */}
      {ordered.filter(isBoxElement).map((element) => (
        <div
          key={`hit-${element.id}`}
          className="element-hit-box"
          style={{
            left: element.x,
            top: element.y,
            width: element.w,
            height: element.h,
            transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
          }}
          title={element.type === 'text' ? t('annotate.doubleClickText') : undefined}
          onPointerDown={(event) => beginElementPointerDown(event, element)}
          onDoubleClick={(event) => {
            event.stopPropagation();
            if (element.type !== 'text') return;
            event.preventDefault();
            onGestureStart?.();
            onSelect(element.id);
            setEditingTextId(element.id);
          }}
        />
      ))}

      {/* 多选时的元素轮廓（不显示缩放手柄，拖动任一选中元素可同时移动） */}
      {multiSelected.filter(isBoxElement).map((element) => (
        <div
          key={`multi-${element.id}`}
          className="element-selection multi-selection"
          style={{
            left: element.x,
            top: element.y,
            width: element.w,
            height: element.h,
            borderWidth: hairline * 1.5,
            transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
          }}
        />
      ))}
      {multiSelected.length > 0 && multiSelected.some(isLineElement) && (
        <svg
          className="multi-line-selection"
          width={size.w}
          height={size.h}
          viewBox={`0 0 ${size.w} ${size.h}`}
        >
          {multiSelected.filter(isLineElement).map((element) => (
            <line
              key={`multi-line-${element.id}`}
              x1={element.from[0]}
              y1={element.from[1]}
              x2={element.to[0]}
              y2={element.to[1]}
              stroke="#2563eb"
              strokeWidth={hairline * 2}
              strokeDasharray={`${hairline * 6} ${hairline * 4}`}
            />
          ))}
        </svg>
      )}

      {/* 图片裁切框：调整归一化裁切范围，完成后自动应用裁切 */}
      {cropTarget && (() => {
        const crop = cropDraft ?? cropTarget.crop ?? { x: 0, y: 0, w: 1, h: 1 };
        const base = getImageBaseBox(cropTarget);
        const frame = {
          x: base.x + crop.x * base.w,
          y: base.y + crop.y * base.h,
          w: crop.w * base.w,
          h: crop.h * base.h,
        };
        return (
          <div
            className="element-selection crop-selection"
            style={{
              left: frame.x,
              top: frame.y,
              width: frame.w,
              height: frame.h,
              borderWidth: hairline * 1.5,
            }}
          >
            {CORNERS.map((corner) => (
              <div
                key={corner.key}
                className="element-handle"
                style={{
                  width: handleSize,
                  height: handleSize,
                  borderWidth: hairline,
                  left: corner.sx < 0 ? -half : frame.w - half,
                  top: corner.sy < 0 ? -half : frame.h - half,
                  cursor: corner.cursor,
                }}
                onPointerDown={(event) => beginCropResize(event, cropTarget, corner)}
              />
            ))}
          </div>
        );
      })()}

      {/* 选中框与手柄 */}
      {selected && isBoxElement(selected) && !cropTarget && (
        <div
          className="element-selection"
          style={{
            left: selected.x,
            top: selected.y,
            width: selected.w,
            height: selected.h,
            borderWidth: hairline * 1.5,
            transform: selected.rotation ? `rotate(${selected.rotation}deg)` : undefined,
          }}
        >
          {CORNERS.map((corner) => {
            const style: CSSProperties = {
              width: handleSize,
              height: handleSize,
              borderWidth: hairline,
              left: corner.sx < 0 ? -half : selected.w - half,
              top: corner.sy < 0 ? -half : selected.h - half,
              cursor: corner.cursor,
            };
            return (
              <div
                key={corner.key}
                className="element-handle"
                style={style}
                onPointerDown={(event) => beginResize(event, selected, corner)}
              />
            );
          })}
          <div
            className="element-rotate-stem"
            style={{
              top: -rotateOffset,
              height: rotateOffset,
              borderLeftWidth: hairline,
            }}
          />
          <div
            className="element-handle"
            style={{
              width: handleSize * 1.1,
              height: handleSize * 1.1,
              borderWidth: hairline,
              borderRadius: '50%',
              left: '50%',
              top: -rotateOffset - (handleSize * 1.1) / 2,
              transform: 'translateX(-50%)',
              cursor: 'grab',
            }}
            onPointerDown={(event) => beginRotate(event, selected)}
          />
        </div>
      )}

      {selectedTable && selectedTableRect && (
        <div
          className="element-selection table-block-selection"
          style={{
            left: selectedTableRect.x,
            top: selectedTableRect.y,
            width: selectedTableRect.w,
            height: selectedTableRect.h,
            borderWidth: hairline * 1.5,
          }}
        >
          {(!selectedTable.kind || selectedTable.kind !== 'content') &&
            CORNERS.map((corner) => (
              <div
                key={corner.key}
                className="element-handle"
                style={{
                  width: handleSize,
                  height: handleSize,
                  borderWidth: hairline,
                  left: corner.sx < 0 ? -half : selectedTableRect.w - half,
                  top: corner.sy < 0 ? -half : selectedTableRect.h - half,
                  cursor: corner.cursor,
                }}
                onPointerDown={(event) =>
                  beginTableResize(event, selectedTable, selectedTableRect, corner)
                }
              />
            ))}
        </div>
      )}

      {selected && isLineElement(selected) && (
        <>
          {(['from', 'to'] as const).map((endpoint) => {
            const point = selected[endpoint];
            return (
              <div
                key={endpoint}
                className="element-endpoint"
                style={{
                  left: point[0],
                  top: point[1],
                  width: endpointSize,
                  height: endpointSize,
                  borderWidth: hairline * 1.5,
                }}
                onPointerDown={(event) => beginEndpointDrag(event, selected, endpoint)}
              />
            );
          })}
        </>
      )}

      {/* 文字标注就地编辑：输入实时写入 layout.json，不改 Markdown；双击可反复编辑 */}
      {editingText && (
        <textarea
          ref={textEditorRef}
          className="element-text-editor"
          value={editingText.text}
          style={{
            left: editingText.x,
            top: editingText.y,
            width: editingText.w,
            height: editingText.h,
            fontSize: editingText.style?.fontSize ?? 30,
            color: editingText.style?.color ?? '#1f2937',
            textAlign: editingText.style?.align ?? 'left',
            transform: editingText.rotation ? `rotate(${editingText.rotation}deg)` : undefined,
          }}
          onChange={(event) => {
            const nextText = event.target.value;
            onChange(editingText.id, { ...editingText, text: nextText });
          }}
          onBlur={stopEditingText}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
              event.preventDefault();
              stopEditingText();
              textEditorRef.current?.blur();
            }
          }}
        />
      )}
    </div>
  );
}
