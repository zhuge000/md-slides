/**
 * 项目内资源地址解析：把 Markdown 中的相对图片路径转换为 asset 协议地址。
 */
import { convertFileSrc } from '@tauri-apps/api/core';
import { isExternalUrl, joinProjectPath } from '@/core/paths';
import { isTauri } from './tauri';

export function resolveProjectAssetSrc(projectDir: string | null, src: string): string {
  if (!src || isExternalUrl(src)) return src;
  if (!projectDir || !isTauri()) return src;
  return convertFileSrc(joinProjectPath(projectDir, src));
}
