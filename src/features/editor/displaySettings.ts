/**
 * 编辑器显示设置：字号与行距。
 * 用 localStorage 持久化 + CSS 变量下发，CodeMirror / 幻灯片预览 / A4 打印共用同一组值，
 * 改设置时无需重建编辑器实例。
 * 两者都是无上下限的正数，可手动输入或用上下键微调。
 */
import { useSyncExternalStore } from 'react';

export interface DisplaySettings {
  /** 正文字号（px） */
  fontSize: number;
  /** 行距倍数 */
  lineHeight: number;
}

const STORAGE_KEY = 'md-slides:editor-display';
export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = { fontSize: 14, lineHeight: 1.45 };

/** 幻灯片内容基准字号/行距（逻辑画布 1280×720），编辑器默认值对应倍率 1 */
export const SLIDE_BASE_FONT_SIZE = 30;
export const SLIDE_BASE_LINE_HEIGHT = 1.55;

export function slideFontScale(fontSize: number): number {
  return fontSize / DEFAULT_DISPLAY_SETTINGS.fontSize;
}

export function slideLineScale(lineHeight: number): number {
  return lineHeight / DEFAULT_DISPLAY_SETTINGS.lineHeight;
}

/** 只拒绝非数值与非正值（CSS 无法使用），不设上下限 */
function sanitize(value: unknown, fallback: number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.round(numeric * 100) / 100;
}

function read(): DisplaySettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DISPLAY_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<DisplaySettings>;
    return {
      fontSize: sanitize(parsed.fontSize, DEFAULT_DISPLAY_SETTINGS.fontSize),
      lineHeight: sanitize(parsed.lineHeight, DEFAULT_DISPLAY_SETTINGS.lineHeight),
    };
  } catch {
    return DEFAULT_DISPLAY_SETTINGS;
  }
}

let current = read();
const listeners = new Set<() => void>();

function applyCssVars(settings: DisplaySettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--editor-font-size', `${settings.fontSize}px`);
  root.setProperty('--editor-line-height', String(settings.lineHeight));
  root.setProperty('--slide-font-scale', String(slideFontScale(settings.fontSize)));
  root.setProperty('--slide-line-scale', String(slideLineScale(settings.lineHeight)));
}
applyCssVars(current);

export function getDisplaySettings(): DisplaySettings {
  return current;
}

export function setDisplaySettings(next: Partial<DisplaySettings>): void {
  const merged: DisplaySettings = {
    fontSize: sanitize(next.fontSize ?? current.fontSize, current.fontSize),
    lineHeight: sanitize(next.lineHeight ?? current.lineHeight, current.lineHeight),
  };
  if (merged.fontSize === current.fontSize && merged.lineHeight === current.lineHeight) return;
  current = merged;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // 无存储权限时仅本次会话生效
  }
  applyCssVars(current);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDisplaySettings(): DisplaySettings {
  return useSyncExternalStore(subscribe, getDisplaySettings, getDisplaySettings);
}
