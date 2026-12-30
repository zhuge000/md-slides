import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { OverflowFit } from '@/core/layout/overflow';
import type { ParsedSlide } from '@/core/markdown/parseDeck';
import type { SlidePatch, SlideSize } from '@/core/model/types';
import { SlideCanvas } from './SlideCanvas';
import type { TargetAnimationRender } from './animation';

interface SlideStageProps {
  slide: ParsedSlide;
  size: SlideSize;
  /** 当前页布局覆盖 */
  patch?: SlidePatch;
  /** 图片相对路径解析器 */
  resolveImageSrc?: (src: string) => string;
  /** 编辑态交互层（标注元素选择/拖拽），不传则纯展示 */
  renderOverlay?: (scale: number) => ReactNode;
  /** 页面溢出自动适配状态回调 */
  onOverflowChange?: (fit: OverflowFit) => void;
  /** 正在裁切的图片元素 ID */
  uncroppedImageId?: string | null;
  /** 放映动效渲染覆盖（按目标 ID） */
  animations?: Record<string, TargetAnimationRender>;
  /** frontmatter 指定的主题与字体 */
  theme?: string;
  font?: string;
  /** 编辑工作区：画布四周留白、可滚动查看画布外内容；留白不参与自适应缩放 */
  workspace?: boolean;
  /** 预览缩放百分比，100 = 适应窗口 */
  zoom?: number;
  /** 滚轮缩放时上报新的缩放百分比 */
  onZoomChange?: (zoom: number) => void;
  /** 每变化一次按预览窗口宽度适应一次 */
  fitWidthToken?: number;
  /** 内容溢出时是否自动缩小（主预览关闭，放映保留） */
  autoFit?: boolean;
}

/** 滚轮缩放时记录鼠标指向的画布逻辑坐标，缩放后把同一点重新对到鼠标下 */
interface ZoomAnchor {
  clientX: number;
  clientY: number;
  lx: number;
  ly: number;
}

/**
 * 编辑态四周工作区留白，固定 CSS 像素。
 * 不能写成 `WORKSPACE_MARGIN * scale`：padding 参与 scale 计算，scale 又反过来改 padding，
 * 形成负反馈环（宽度/高度两个约束交替收敛）导致预览持续抖动，刷新重建舞台后尤其明显。
 * 这段留白只用于滚动查看画布外内容，不参与舞台自适应缩放。
 */
const WORKSPACE_PADDING_CSS = 320;

/** 舞台上是否存在画布外元素/块（决定是否需要显示滚动条去查看临时停放区） */
function hasOffCanvasContent(patch: SlidePatch | undefined, size: SlideSize): boolean {
  if (!patch) return false;
  const outside = (r: { x: number; y: number; w: number; h: number }) =>
    r.x < 0 || r.y < 0 || r.x + r.w > size.w || r.y + r.h > size.h;
  if (patch.elements?.some((element) =>
    element.type === 'arrow' || element.type === 'divider'
      ? outside({
          x: Math.min(element.from[0], element.to[0]),
          y: Math.min(element.from[1], element.to[1]),
          w: Math.abs(element.to[0] - element.from[0]),
          h: Math.abs(element.to[1] - element.from[1]),
        })
      : outside(element),
  )) {
    return true;
  }
  return Object.values(patch.boxes ?? {}).some(outside);
}

/** 固定逻辑画布（默认 1280×720），通过 CSS transform 等比缩放适配容器 */
export function SlideStage({
  slide,
  size,
  patch,
  resolveImageSrc,
  renderOverlay,
  onOverflowChange,
  uncroppedImageId,
  animations,
  theme,
  font,
  workspace: workspaceProp,
  zoom = 100,
  onZoomChange,
  fitWidthToken = 0,
  autoFit = true,
}: SlideStageProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const zoomRef = useRef(zoom);
  const scaleRef = useRef(1);
  const lastFitToken = useRef(0);
  const [autoScale, setAutoScale] = useState(1);
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  // 编辑态在画布四周留出工作区，画布外的临时内容也能看到并拖回
  const workspace = workspaceProp ?? Boolean(renderOverlay);
  const zoomFactor = Math.max(0.1, Math.min(5, zoom / 100));
  const scale = autoScale * zoomFactor;
  zoomRef.current = zoom;
  scaleRef.current = scale;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const update = () => {
      const cs = getComputedStyle(el);
      // 工作区留白是滚动外扩，不能扣掉：否则「本页有无可拖动块」会改变舞台缩放
      const padX = workspace ? 0 : parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const padY = workspace ? 0 : parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const w = el.clientWidth - padX;
      const h = el.clientHeight - padY;
      if (w <= 0 || h <= 0) return;
      setViewportSize((previous) =>
        previous.w === el.clientWidth && previous.h === el.clientHeight
          ? previous
          : { w: el.clientWidth, h: el.clientHeight },
      );
      const next = Math.min(w / size.w, h / size.h);
      // 浮点微差也要拦住，否则 ResizeObserver 会不断触发无意义的重渲染
      setAutoScale((previous) => (Math.abs(previous - next) < 0.0005 ? previous : next));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [size.w, size.h, workspace]);

  // 页面完整显示且没有画布外内容时隐藏滚动条，避免工作区留白制造「虚假滚动条」
  const frameW = size.w * scale;
  const frameH = size.h * scale;
  const scrollbarsNeeded =
    frameW > viewportSize.w + 1 ||
    frameH > viewportSize.h + 1 ||
    hasOffCanvasContent(patch, size);

  // 滚轮缩放：原生监听才能 preventDefault，React 的 onWheel 是 passive
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !onZoomChange) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const frame = el.firstElementChild as HTMLElement | null;
      if (!frame) return;
      const rect = frame.getBoundingClientRect();
      anchorRef.current = {
        clientX: event.clientX,
        clientY: event.clientY,
        lx: (event.clientX - rect.left) / scaleRef.current,
        ly: (event.clientY - rect.top) / scaleRef.current,
      };
      onZoomChange(zoomRef.current * Math.exp(-event.deltaY * 0.0015));
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [onZoomChange]);

  // 适应窗口宽度：画布宽度铺满预览视口宽度，缩放后重新居中
  useEffect(() => {
    if (fitWidthToken === lastFitToken.current) return;
    lastFitToken.current = fitWidthToken;
    const el = viewportRef.current;
    if (!el || !onZoomChange || autoScale <= 0) return;
    anchorRef.current = null;
    onZoomChange(((el.clientWidth / size.w) / autoScale) * 100);
  }, [fitWidthToken, autoScale, size.w, onZoomChange]);

  // 缩放后把视口对准画布中心；滚轮缩放时改为保持鼠标下的那一点不动
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || !workspace) return;
    const frame = el.firstElementChild as HTMLElement | null;
    if (!frame) return;
    const raf = requestAnimationFrame(() => {
      const frameRect = frame.getBoundingClientRect();
      const anchor = anchorRef.current;
      if (anchor) {
        el.scrollLeft += frameRect.left - (anchor.clientX - anchor.lx * scale);
        el.scrollTop += frameRect.top - (anchor.clientY - anchor.ly * scale);
        anchorRef.current = null;
        return;
      }
      const viewportRect = el.getBoundingClientRect();
      el.scrollLeft +=
        frameRect.left + frameRect.width / 2 - (viewportRect.left + el.clientWidth / 2);
      el.scrollTop +=
        frameRect.top + frameRect.height / 2 - (viewportRect.top + el.clientHeight / 2);
    });
    return () => cancelAnimationFrame(raf);
  }, [scale, workspace, viewportSize.w, viewportSize.h]);

  /** 按住画布外空白区拖动平移工作区（与滚动条等价，不依赖可见滚动条） */
  const handleWorkspacePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!workspace || event.button !== 0 || event.target !== event.currentTarget) return;
    const el = event.currentTarget;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = el.scrollLeft;
    const startTop = el.scrollTop;
    el.classList.add('is-panning');
    const handleMove = (moveEvent: PointerEvent) => {
      el.scrollLeft = startLeft - (moveEvent.clientX - startX);
      el.scrollTop = startTop - (moveEvent.clientY - startY);
    };
    const handleUp = () => {
      el.classList.remove('is-panning');
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  return (
    <div
      className={[
        'stage-viewport',
        workspace ? 'stage-viewport-workspace' : '',
        workspace && !scrollbarsNeeded ? 'stage-no-scrollbars' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      ref={viewportRef}
      onPointerDown={handleWorkspacePan}
    >
      <div
        className="stage-frame"
        style={{
          width: size.w * scale,
          height: size.h * scale,
          ...(workspace ? { margin: WORKSPACE_PADDING_CSS } : {}),
        }}
      >
        <div className="stage-scale" style={{ transform: `scale(${scale})` }}>
          <SlideCanvas
            slide={slide}
            size={size}
            patch={patch}
            resolveImageSrc={resolveImageSrc}
            baseScale={scale}
            workspace={workspace}
            autoFit={autoFit}
            renderOverlay={renderOverlay}
            onOverflowChange={onOverflowChange}
            uncroppedImageId={uncroppedImageId}
            animations={animations}
            theme={theme}
            font={font}
          />
        </div>
      </div>
    </div>
  );
}
