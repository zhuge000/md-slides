/**
 * 从 Markdown 与 layout 中收集资源引用（图片与原始 HTML 视频），供资源管理（未引用清理、缺失检查）使用。
 */
import type { LayoutPatch } from '@/core/model/types';
import { decodeAssetUriPath } from '@/core/paths';
import { getVideoSources } from '@/core/layout/videoBlocks';
import { getBlockImages, parseDeck } from '@/core/markdown/parseDeck';

export function collectImageReferences(markdown: string, layout?: LayoutPatch): string[] {
  const refs = new Set<string>();
  const parsed = parseDeck(markdown);
  for (const slide of parsed.slides) {
    for (const block of slide.blocks) {
      for (const image of getBlockImages(block)) {
        const src = decodeAssetUriPath(image.src.trim());
        if (src && !/^(https?:|data:|blob:)/i.test(src)) refs.add(src);
      }
      for (const src of getVideoSources(block)) {
        const trimmed = decodeAssetUriPath(src.trim());
        if (trimmed && !/^(https?:|data:|blob:)/i.test(trimmed)) refs.add(trimmed);
      }
    }
  }
  if (layout) {
    for (const patch of Object.values(layout.slides)) {
      for (const element of patch.elements ?? []) {
        if (element.type === 'image') {
          const src = decodeAssetUriPath(element.src.trim());
          if (src && !/^(https?:|data:|blob:)/i.test(src)) refs.add(src);
        }
      }
    }
  }
  return Array.from(refs).sort();
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** 统计资源目录下的未引用文件与缺失引用（引用位于 assetsDir 内但文件不存在） */
export function analyzeAssets(
  assetsDir: string,
  listedFiles: string[],
  references: string[],
): { unused: string[]; missing: string[] } {
  const dirPrefix = `${normalizePath(assetsDir).replace(/\/$/, '')}/`;
  const existing = new Set(listedFiles.map(normalizePath));
  const referencedInAssets = new Set<string>();
  const missing: string[] = [];
  for (const ref of references) {
    const normalized = normalizePath(ref);
    if (!normalized.startsWith(dirPrefix)) continue;
    referencedInAssets.add(normalized);
    if (!existing.has(normalized)) missing.push(ref);
  }
  const unused = listedFiles
    .map(normalizePath)
    .filter((file) => !referencedInAssets.has(file))
    .sort();
  return { unused, missing: Array.from(new Set(missing)).sort() };
}

/** 把 Markdown 中某图片路径的全部引用替换为新路径（同时兼容标准图片语法） */
export function replaceImageReference(markdown: string, oldSrc: string, newSrc: string): string {
  if (!oldSrc || oldSrc === newSrc) return markdown;
  return markdown.split(oldSrc).join(newSrc);
}
