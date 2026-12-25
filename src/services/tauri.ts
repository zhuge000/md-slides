/**
 * Tauri 能力的前端唯一出口。
 * 业务模块不要直接引用 @tauri-apps/api，统一走这里，便于非 Tauri 环境降级。
 */
import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** 与 Cargo.toml / tauri.conf.json / package.json 保持一致 */
export const APP_VERSION = '2026.12.25';

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getAppVersion(): Promise<string> {
  if (!isTauri()) return APP_VERSION;
  try {
    return (await getVersion()) || APP_VERSION;
  } catch {
    return APP_VERSION;
  }
}

/** 界面按 YYYYMMDD 显示日期版本号（如 2026.12.25 → 20261225） */
export function displayAppVersion(version: string): string {
  return /^\d{4}\.\d{1,2}\.\d{1,2}$/.test(version) ? version.replace(/\./g, '') : version;
}

export function setWindowTitle(title: string): void {
  if (!isTauri()) return;
  getCurrentWindow().setTitle(title).catch(() => undefined);
}

export async function invokeCommand<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!isTauri()) {
    throw new Error(`当前不在 Tauri 环境中，无法调用命令：${command}`);
  }
  return invoke<T>(command, args);
}
