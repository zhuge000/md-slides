/**
 * 项目内资源地址解析：把 Markdown 中的相对图片路径转换为 asset 协议地址。
 */
import { convertFileSrc } from '@tauri-apps/api/core';
import { decodeAssetUriPath, isExternalUrl, joinProjectPath } from '@/core/paths';
import { isTauri } from './tauri';

/** 去掉 Windows canonicalize 产生的 \\?\ 前缀：JS 版 convertFileSrc 不做 dunce::simplified，
 *  带前缀的绝对路径会编码成 %5C%5C%3F...，asset 协议在部分 WebView2 环境下无法加载 */
export function normalizeProjectDir(projectDir: string): string {
  return projectDir.replace(/^\\\\\?\\/, '');
}

export function resolveProjectAssetSrc(projectDir: string | null, src: string): string {
  if (!src || isExternalUrl(src)) return src;
  if (!projectDir || !isTauri()) return src;
  // convertFileSrc 会整体 encodeURIComponent；先还原成磁盘上的 UTF-8 路径，避免中文被二次编码
  return convertFileSrc(joinProjectPath(normalizeProjectDir(projectDir), decodeAssetUriPath(src)));
}

/** 把 asset 协议地址还原成项目内相对路径，用于加载失败时改走 data URL */
export function projectAssetRelativePath(projectDir: string, assetUrl: string): string | null {
  const normalized = normalizeProjectDir(projectDir);
  const separator = normalized.includes('\\') ? '\\' : '/';
  const prefix = encodeURIComponent(`${normalized.replace(/[\\/]+$/, '')}${separator}`);
  if (!assetUrl.includes(prefix)) return null;
  const index = assetUrl.indexOf(prefix);
  const relative = decodeAssetUriPath(assetUrl.slice(index + prefix.length));
  return relative.replace(/\\/g, '/').replace(/^\/+/, '') || null;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico)(?:[?#].*)?$/i;

/**
 * 收集 Markdown 中引用到的本地图片路径（相对项目目录）。
 * asset 协议的可用性受 Windows 长路径前缀、动态 scope 与 WebView2 版本影响，
 * 因此图片统一预先读成 data URL，避免依赖该协议。
 */
export function collectLocalImageRefs(markdown: string): string[] {
  const refs = new Set<string>();
  const add = (raw: string | undefined) => {
    if (!raw) return;
    const src = decodeAssetUriPath(raw.trim().replace(/^<|>$/g, ''));
    if (!src || isExternalUrl(src) || !IMAGE_EXT_RE.test(src)) return;
    refs.add(src);
  };
  for (const match of markdown.matchAll(/!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^)\s]+))/g)) {
    add(match[1] ?? match[2]);
  }
  for (const match of markdown.matchAll(/\b(?:src|poster)\s*=\s*"([^"]+)"/g)) add(match[1]);
  return [...refs];
}
