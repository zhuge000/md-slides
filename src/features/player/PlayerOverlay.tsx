import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { AnimationStep } from '@/core/anim/sequence';
import { useI18n } from '@/i18n';
import { isTauri } from '@/services/tauri';
import type { ParsedSlide } from '@/core/markdown/parseDeck';
import type { SlidePatch, SlideSize } from '@/core/model/types';
import {
  buildAnimationRenderMap,
  type TargetAnimationRender,
} from '@/renderer/stage/animation';
import { SlideStage } from '@/renderer/stage/SlideStage';

type PlayerTool = 'pointer' | 'pen' | 'laser';

interface InkStroke {
  points: Array<[number, number]>;
}

interface PlayerOverlayProps {
  slide: ParsedSlide;
  size: SlideSize;
  patch?: SlidePatch;
  index: number;
  total: number;
  /** 当前页动画步骤序列与当前步骤（-1 表示第一步动画尚未触发） */
  steps: AnimationStep[];
  step: number;
  onNext: () => void;
  onPrev: () => void;
  /** 跳转到指定页（0 基原页码） */
  onGoTo?: (index: number) => void;
  /** 可见页的原索引映射；隐藏页不参与放映与页码跳转 */
  visibleIndices?: number[];
  onExit: () => void;
  /** 图片相对路径解析器 */
  resolveImageSrc?: (src: string) => string;
  /** 放映开始时间戳（毫秒），用于计时 */
  startedAt: number;
  theme?: string;
  font?: string;
}

type ControlsEdge = 'left' | 'right' | 'top' | 'bottom' | 'cursor';

const SHOW_TIMER_KEY = 'md-slides:show-timer';
const CONTROLS_EDGE_PX = 28;
const CONTROLS_HEIGHT = 208;
const CONTROLS_WIDTH = 208;
const CONTROLS_MARGIN = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 返回鼠标所在的最近屏幕边缘；超出触发带返回 null */
function edgeAt(x: number, y: number): ControlsEdge | null {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const candidates: Array<[ControlsEdge, number]> = [
    ['left', x],
    ['right', width - x],
    ['top', y],
    ['bottom', height - y],
  ];
  let best: ControlsEdge | null = null;
  let distance = Infinity;
  for (const [edge, value] of candidates) {
    if (value < distance) {
      distance = value;
      best = edge;
    }
  }
  return distance <= CONTROLS_EDGE_PX ? best : null;
}

function PlayerIcon({ kind }: { kind: 'pointer' | 'pen' | 'laser' | 'eraser' | 'clock' }) {
  switch (kind) {
    case 'pointer':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <rect x="5.5" y="2.5" width="9" height="15" rx="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 2.8v5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'pen':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M13.8 3.2 16.8 6.2 7.4 15.6 3.6 16.4 4.4 12.6Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="m12 5 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'laser':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="2.5" fill="currentColor" />
          <path d="M10 2.4v2.1M10 15.5v2.1M2.4 10h2.1M15.5 10h2.1M4.6 4.6l1.5 1.5M13.9 13.9l1.5 1.5M15.4 4.6l-1.5 1.5M6.1 13.9l-1.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'eraser':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M8.7 15.8h7.8M4.1 12.1l5.1-5.1a1.6 1.6 0 0 1 2.3 0l3.5 3.5a1.6 1.6 0 0 1 0 2.3l-3.4 3.4H7.5L4.1 12.1Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="m8.2 8 4.7 4.7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'clock':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 6v4.3l2.8 1.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    if (value === null) return fallback;
    return value === '1';
  } catch {
    return fallback;
  }
}

function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/** 全屏放映覆盖层：方向键 / 空格 / 点击翻页，ESC 退出；含计时、画笔/激光笔与四边/右键唤出的图标工具栏 */
export function PlayerOverlay({
  slide,
  size,
  patch,
  index,
  total,
  steps,
  step,
  onNext,
  onPrev,
  onGoTo,
  visibleIndices,
  onExit,
  resolveImageSrc,
  startedAt,
  theme,
  font,
}: PlayerOverlayProps) {
  const { t } = useI18n();
  const pageCount = visibleIndices?.length ?? total;
  const goToPosition = (position: number) => {
    const clamped = clamp(position, 0, Math.max(0, pageCount - 1));
    onGoTo?.(visibleIndices ? visibleIndices[clamped] : clamped);
  };
  const overlayRef = useRef<HTMLDivElement>(null);
  const penDownRef = useRef(false);
  const controlsHoveredRef = useRef(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [controlsEdge, setControlsEdge] = useState<ControlsEdge>('left');
  const [controlsPos, setControlsPos] = useState({ x: 0, y: 0 });
  const [tool, setTool] = useState<PlayerTool>('pointer');
  const [showTimer, setShowTimer] = useState(() => readBool(SHOW_TIMER_KEY, false));
  const [now, setNow] = useState(() => Date.now());
  const [strokes, setStrokes] = useState<InkStroke[]>([]);
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null);
  const [pageDraft, setPageDraft] = useState(String(index + 1));
  const pageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setPageDraft(String(index + 1)), [index]);

  const jumpToPage = () => {
    const page = Number.parseInt(pageDraft, 10);
    if (!Number.isFinite(page) || !onGoTo) return;
    goToPosition(page - 1);
  };

  const hideControls = () => {
    controlsHoveredRef.current = false;
    setControlsOpen(false);
  };

  const revealControls = (edge: ControlsEdge, clientX: number, clientY: number) => {
    const halfW = CONTROLS_WIDTH / 2;
    const halfH = CONTROLS_HEIGHT / 2;
    setControlsEdge(edge);
    setControlsPos({
      x: clamp(clientX, CONTROLS_MARGIN + halfW, window.innerWidth - CONTROLS_MARGIN - halfW),
      y: clamp(clientY, CONTROLS_MARGIN + halfH, window.innerHeight - CONTROLS_MARGIN - halfH),
    });
    setControlsOpen(true);
  };

  const animations = useMemo<Record<string, TargetAnimationRender>>(
    () => buildAnimationRenderMap(steps, step),
    [steps, step],
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SHOW_TIMER_KEY, showTimer ? '1' : '0');
    } catch {
      // 忽略存储失败
    }
  }, [showTimer]);

  // 切页时清空临时笔迹
  useEffect(() => {
    setStrokes([]);
    penDownRef.current = false;
  }, [index]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('select, input, textarea')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onExit();
      } else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) {
        event.preventDefault();
        onNext();
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) {
        event.preventDefault();
        onPrev();
      } else if (event.key === 'Home' && onGoTo) {
        event.preventDefault();
        goToPosition(0);
      } else if (event.key === 'End' && onGoTo) {
        event.preventDefault();
        goToPosition(pageCount - 1);
      } else if (event.key.toLowerCase() === 'g' && onGoTo) {
        event.preventDefault();
        setControlsOpen(true);
        pageInputRef.current?.focus();
        pageInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onNext, onPrev, onExit, onGoTo, goToPosition, pageCount]);

  useEffect(() => {
    // 桌面端由原生窗口全屏到观众显示器，避免 HTML 全屏与演讲者多窗口冲突
    if (isTauri()) return;
    const root = document.documentElement;
    if (root.requestFullscreen) {
      root.requestFullscreen().catch(() => undefined);
    }
    return () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));

  const controlsStyle: CSSProperties =
    controlsEdge === 'top' || controlsEdge === 'bottom'
      ? { left: controlsPos.x }
      : controlsEdge === 'cursor'
        ? { left: controlsPos.x, top: controlsPos.y }
        : { top: controlsPos.y };

  const localPoint = (event: ReactPointerEvent<HTMLDivElement>): [number, number] => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return [event.clientX, event.clientY];
    return [event.clientX - rect.left, event.clientY - rect.top];
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (tool === 'laser') {
      setLaser({ x: event.clientX, y: event.clientY });
      return;
    }
    if (tool !== 'pen') return;
    event.preventDefault();
    penDownRef.current = true;
    overlayRef.current?.setPointerCapture(event.pointerId);
    const point = localPoint(event);
    setStrokes((previous) => [...previous, { points: [point] }]);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!penDownRef.current && !controlsHoveredRef.current) {
      const edge = edgeAt(event.clientX, event.clientY);
      if (edge) {
        revealControls(edge, event.clientX, event.clientY);
      } else if (controlsOpen && controlsEdge !== 'cursor') {
        hideControls();
      }
    }
    if (tool === 'laser') {
      setLaser({ x: event.clientX, y: event.clientY });
    }
    if (tool !== 'pen' || !penDownRef.current) return;
    const point = localPoint(event);
    setStrokes((previous) => {
      if (previous.length === 0) return previous;
      const last = previous[previous.length - 1];
      const updated: InkStroke = { points: [...last.points, point] };
      return [...previous.slice(0, -1), updated];
    });
  };

  const handlePointerUp = () => {
    penDownRef.current = false;
  };

  const handleOverlayClick = () => {
    if (controlsOpen && controlsEdge === 'cursor') {
      hideControls();
      return;
    }
    if (tool !== 'pointer') return;
    onNext();
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (controlsOpen && controlsEdge === 'cursor') {
      hideControls();
    } else {
      revealControls('cursor', event.clientX, event.clientY);
    }
  };

  const hint =
    steps.length > 0
      ? t('player.hintWithSteps', {
          index: index + 1,
          total: pageCount,
          step: Math.max(0, step + 1),
          steps: steps.length,
        })
      : t('player.hint', { index: index + 1, total: pageCount });

  return (
    <div
      ref={overlayRef}
      className={`player-overlay tool-${tool}`}
      style={{ cursor: tool === 'laser' ? 'none' : tool === 'pen' ? 'crosshair' : 'pointer' }}
      onClick={handleOverlayClick}
      onContextMenu={handleContextMenu}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        setLaser(null);
        hideControls();
      }}
      role="presentation"
    >
      <div className="player-stage">
        <SlideStage
          slide={slide}
          size={size}
          patch={patch}
          resolveImageSrc={resolveImageSrc}
          animations={animations}
          theme={theme}
          font={font}
        />
      </div>
      <svg className="player-ink" aria-hidden="true">
        {strokes.map((stroke, strokeIndex) => (
          <polyline
            key={strokeIndex}
            points={stroke.points.map(([x, y]) => `${x},${y}`).join(' ')}
            fill="none"
            stroke="#ef4444"
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {tool === 'laser' && laser && (
        <span className="player-laser" style={{ left: laser.x, top: laser.y }} aria-hidden="true" />
      )}
      {showTimer && (
        <div className="player-timer" title={t('player.timerTitle')}>
          {formatElapsed(elapsed)}
        </div>
      )}
      <div
        className={`player-controls edge-${controlsEdge}${controlsOpen ? ' is-open' : ''}`}
        style={controlsStyle}
        aria-hidden={!controlsOpen}
        onClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerMove={(event) => event.stopPropagation()}
        onPointerEnter={() => {
          controlsHoveredRef.current = true;
          setControlsOpen(true);
        }}
        onPointerLeave={hideControls}
      >
        <span className="player-tool-group">
          {(
            [
              ['pointer', 'player.toolPointer'],
              ['pen', 'player.toolPen'],
              ['laser', 'player.toolLaser'],
            ] as const
          ).map(([value, key]) => (
            <button
              key={value}
              type="button"
              className={tool === value ? 'player-control-btn is-active' : 'player-control-btn'}
              title={t(key)}
              aria-label={t(key)}
              aria-pressed={tool === value}
              onClick={() => setTool(value)}
            >
              <PlayerIcon kind={value} />
            </button>
          ))}
        </span>
        <span className="player-control-divider" />
        <span className="player-tool-group">
          <button
            type="button"
            className="player-control-btn"
            title={t('player.clearInk')}
            aria-label={t('player.clearInk')}
            disabled={strokes.length === 0}
            onClick={() => setStrokes([])}
          >
            <PlayerIcon kind="eraser" />
          </button>
          <button
            type="button"
            className={showTimer ? 'player-control-btn is-active' : 'player-control-btn'}
            title={showTimer ? t('player.timerOn') : t('player.timerOff')}
            aria-label={showTimer ? t('player.timerOn') : t('player.timerOff')}
            aria-pressed={showTimer}
            onClick={() => setShowTimer((value) => !value)}
          >
            <PlayerIcon kind="clock" />
          </button>
        </span>
        <span className="player-control-divider" />
        <span className="player-tool-group player-page-jump">
          <input
            ref={pageInputRef}
            type="number"
            min={1}
            max={pageCount}
            value={pageDraft}
            aria-label={t('player.goToPage')}
            title={t('player.goToPageTitle')}
            onChange={(event) => setPageDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                jumpToPage();
                pageInputRef.current?.blur();
              }
            }}
            onBlur={jumpToPage}
          />
          <span className="player-page-total">/ {pageCount}</span>
        </span>
      </div>
      <div className="player-hint">{hint}</div>
    </div>
  );
}
