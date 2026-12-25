/**
 * 双窗口放映：演讲者窗口管理、状态广播与控制事件。
 * 所有 Tauri 多窗口/事件调用集中在此，非 Tauri 环境自动降级。
 */
import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import {
  availableMonitors,
  getCurrentWindow,
  LogicalPosition,
  LogicalSize,
  primaryMonitor,
  type Monitor,
} from '@tauri-apps/api/window';
import type { ParsedSlide } from '@/core/markdown/parseDeck';
import type { SlidePatch, SlideSize } from '@/core/model/types';
import { isTauri } from './tauri';

export const PRESENTER_LABEL = 'presenter';

export type PresenterControlAction = 'prev' | 'next' | 'exit' | 'swap';

const SWAP_STORAGE_KEY = 'md-slides:presenter-swap';

function readSwapped(): boolean {
  try {
    return localStorage.getItem(SWAP_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let displaysSwapped = readSwapped();

/** 内外屏是否被手动交换（纠正系统自动识别反了的情况） */
export function getDisplaysSwapped(): boolean {
  return displaysSwapped;
}

export function toggleDisplaysSwapped(): boolean {
  displaysSwapped = !displaysSwapped;
  try {
    localStorage.setItem(SWAP_STORAGE_KEY, displaysSwapped ? '1' : '0');
  } catch {
    // 忽略存储异常
  }
  return displaysSwapped;
}

export interface PresenterPayload {
  slide: ParsedSlide;
  size: SlideSize;
  patch?: SlidePatch;
  index: number;
  total: number;
  /** 当前动画步骤（-1 表示尚未触发第一步）与总步骤数 */
  step: number;
  stepCount: number;
  notes: string;
  nextTitle: string;
  nextNotes: string;
  projectDir: string | null;
  /** 下一页完整数据（用于演讲者视图缩略图） */
  nextSlide: ParsedSlide | null;
  nextPatch?: SlidePatch;
  /** 放映开始时间戳（毫秒），用于演讲者窗口计时 */
  startedAt: number;
  theme?: string;
  font?: string;
}

const EVENT_STATE = 'md-slides:presenter-state';
const EVENT_READY = 'md-slides:presenter-ready';
const EVENT_CONTROL = 'md-slides:presenter-control';

function isBuiltInMonitor(monitor: Monitor): boolean {
  const name = (monitor.name ?? '').toLowerCase();
  return /built-in|color lcd|liquid retina|internal|integrated|内建|内置|内藏/.test(name);
}

function monitorArea(monitor: Monitor): number {
  return monitor.size.width * monitor.size.height;
}

export interface PresentationDisplays {
  monitors: Monitor[];
  /** 观众全屏窗口所在显示器 */
  audience: Monitor;
  /** 演讲者视图窗口所在显示器 */
  presenter: Monitor;
}

/**
 * 自动识别多显示器布局（类似 PowerPoint 双屏放映）：
 * - 有内建屏幕（MacBook 屏幕）时：内建屏显示演讲者视图，外接显示器全屏显示观众幻灯片；
 * - 无内建屏信息时：优先把高 DPI/较小屏幕给演讲者，主显示器若无明显高 DPI 差异则作演讲者屏，
 *   面积最大的另一块屏幕作为观众屏。
 */
export async function resolvePresentationDisplays(): Promise<PresentationDisplays | null> {
  if (!isTauri()) return null;
  const monitors = await availableMonitors();
  if (monitors.length === 0) return null;
  if (monitors.length === 1) {
    return { monitors, audience: monitors[0], presenter: monitors[0] };
  }

  let presenter = monitors.find(isBuiltInMonitor) ?? null;
  if (!presenter) {
    const primary = await primaryMonitor().catch(() => null);
    const maxScale = Math.max(...monitors.map((monitor) => monitor.scaleFactor));
    const minScale = Math.min(...monitors.map((monitor) => monitor.scaleFactor));
    if (maxScale - minScale >= 0.1) {
      // 混合 DPI 时通常是内建 Retina 屏（高 DPI）作为演讲者屏
      presenter =
        monitors.find((monitor) => monitor.scaleFactor === maxScale) ?? primary ?? monitors[0];
    } else {
      presenter =
        primary ?? monitors.find((monitor) => monitor.position.x === 0 && monitor.position.y === 0) ?? monitors[0];
    }
  }

  const others = monitors.filter((monitor) => monitor !== presenter);
  let audience = others.sort((a, b) => monitorArea(b) - monitorArea(a))[0] ?? presenter;
  if (displaysSwapped) {
    [audience, presenter] = [presenter, audience];
  }
  return { monitors, audience, presenter };
}

/** 供 UI 提示当前内外屏分配，便于用户判断是否需要交换 */
export async function describeDisplayTargets(): Promise<{
  count: number;
  audience: string;
  presenter: string;
} | null> {
  const displays = await resolvePresentationDisplays().catch(() => null);
  if (!displays) return null;
  return {
    count: displays.monitors.length,
    audience: displays.audience.name || `#${displays.monitors.indexOf(displays.audience) + 1}`,
    presenter: displays.presenter.name || `#${displays.monitors.indexOf(displays.presenter) + 1}`,
  };
}

function monitorWorkAreaLogical(monitor: Monitor) {
  const scale = monitor.scaleFactor || 1;
  return {
    x: monitor.workArea.position.x / scale,
    y: monitor.workArea.position.y / scale,
    width: monitor.workArea.size.width / scale,
    height: monitor.workArea.size.height / scale,
  };
}

async function layoutPresenterWindow(win: WebviewWindow, monitor: Monitor): Promise<void> {
  const area = monitorWorkAreaLogical(monitor);
  const width = Math.round(Math.min(1100, Math.max(720, area.width * 0.72)));
  const height = Math.round(Math.min(860, Math.max(520, area.height * 0.82)));
  const x = Math.round(area.x + Math.max(0, (area.width - width) / 2));
  const y = Math.round(area.y + Math.max(0, (area.height - height) / 2));
  await win.setSize(new LogicalSize(width, height)).catch(() => undefined);
  await win.setPosition(new LogicalPosition(x, y)).catch(() => undefined);
}

async function createPresenterWindow(monitor: Monitor | null): Promise<boolean> {
  const existing = await WebviewWindow.getByLabel(PRESENTER_LABEL);
  if (existing) {
    if (monitor) await layoutPresenterWindow(existing, monitor);
    await existing.show().catch(() => undefined);
    await existing.setFocus().catch(() => undefined);
    return true;
  }

  let options: {
    url: string;
    title: string;
    width: number;
    height: number;
    x?: number;
    y?: number;
    minWidth: number;
    minHeight: number;
    resizable: boolean;
    focus: boolean;
  } = {
    url: 'index.html?presenter=1',
    title: '演讲者视图',
    width: 980,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    resizable: true,
    focus: false,
  };
  if (monitor) {
    const area = monitorWorkAreaLogical(monitor);
    const width = Math.round(Math.min(1100, Math.max(720, area.width * 0.72)));
    const height = Math.round(Math.min(860, Math.max(520, area.height * 0.82)));
    options = {
      ...options,
      width,
      height,
      x: Math.round(area.x + Math.max(0, (area.width - width) / 2)),
      y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
    };
  }
  const win = new WebviewWindow(PRESENTER_LABEL, options);
  await new Promise<void>((resolve, reject) => {
    win.once('tauri://created', () => resolve());
    win.once('tauri://error', (event) => reject(event));
  });
  await win.show().catch(() => undefined);
  await win.setFocus().catch(() => undefined);
  return true;
}

/** 打开（或复用并聚焦）演讲者窗口；非 Tauri 或失败时返回 false，调用方继续单窗口放映 */
export async function openPresenterWindow(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const displays = await resolvePresentationDisplays();
    return await createPresenterWindow(displays?.presenter ?? null);
  } catch {
    return false;
  }
}

/**
 * 开始放映：仅双屏且启用「演讲者视图」时创建演讲者窗口；
 * 单屏或勾选关闭时只把主窗口全屏，不弹演讲者窗口。
 * 返回是否打开了演讲者窗口。
 */
export async function startPresentation(options: {
  presenterEnabled?: boolean;
} = {}): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const displays = await resolvePresentationDisplays().catch(() => null);
    const dual = Boolean(displays && displays.monitors.length > 1);
    const usePresenter = options.presenterEnabled === true && dual;
    if (!usePresenter) await closePresenterWindow();
    else await createPresenterWindow(displays?.presenter ?? null);

    if (displays) {
      const main = getCurrentWindow();
      const audience = displays.audience;
      if (dual) {
        const scale = audience.scaleFactor || 1;
        const pos = new LogicalPosition(
          audience.position.x / scale,
          audience.position.y / scale,
        );
        try {
          await main.setPosition(pos);
        } catch {
          // 移动窗口失败时仍尝试在目标显示器全屏
        }
        await main.setFocus().catch(() => undefined);
        try {
          await main.setFullscreenOnMonitor(audience.position);
        } catch {
          await main.setFullscreen(true).catch(() => undefined);
        }
      } else {
        await main.setFullscreen(true).catch(() => undefined);
      }
      // 进入全屏后重新聚焦演讲者窗口，确保备注窗口在最前
      if (usePresenter) {
        const presenter = await WebviewWindow.getByLabel(PRESENTER_LABEL);
        if (presenter) await presenter.setFocus().catch(() => undefined);
      }
    }
    return usePresenter;
  } catch {
    return false;
  }
}

export async function stopPresentation(): Promise<void> {
  if (!isTauri()) return;
  await closePresenterWindow();
  try {
    const main = getCurrentWindow();
    await main.setFullscreen(false);
  } catch {
    // 退出全屏失败时忽略
  }
}

export async function closePresenterWindow(): Promise<void> {
  if (!isTauri()) return;
  try {
    const existing = await WebviewWindow.getByLabel(PRESENTER_LABEL);
    if (existing) await existing.destroy();
  } catch {
    // 窗口已关闭时忽略
  }
}

export async function emitPresenterState(payload: PresenterPayload): Promise<void> {
  if (!isTauri()) return;
  try {
    await emit(EVENT_STATE, payload);
  } catch {
    // 演讲者窗口不存在时忽略
  }
}

export async function subscribePresenterState(
  handler: (payload: PresenterPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return async () => undefined;
  return listen<PresenterPayload>(EVENT_STATE, (event) => handler(event.payload));
}

export async function emitPresenterReady(): Promise<void> {
  if (!isTauri()) return;
  try {
    await emit(EVENT_READY);
  } catch {
    // 忽略
  }
}

export async function subscribePresenterReady(handler: () => void): Promise<UnlistenFn> {
  if (!isTauri()) return async () => undefined;
  return listen(EVENT_READY, () => handler());
}

export async function emitPresenterControl(action: PresenterControlAction): Promise<void> {
  if (!isTauri()) return;
  try {
    await emit(EVENT_CONTROL, { action });
  } catch {
    // 忽略
  }
}

export async function subscribePresenterControl(
  handler: (action: PresenterControlAction) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return async () => undefined;
  return listen<{ action: PresenterControlAction }>(EVENT_CONTROL, (event) =>
    handler(event.payload.action),
  );
}
