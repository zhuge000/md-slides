/** 剪贴板 / 拖放中的媒体文件识别（图片与视频） */

export type PasteMediaKind = 'image' | 'video';

export interface ClipboardMediaFile {
  file: File;
  kind: PasteMediaKind;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;
const VIDEO_EXT_RE = /\.(mp4|m4v|webm|ogv|ogg|mov)$/i;

/** 根据 MIME 或文件名扩展名判断媒体类型；非图片/视频返回 null */
export function classifyMediaFile(file: File): PasteMediaKind | null {
  const type = file.type.toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (IMAGE_EXT_RE.test(file.name)) return 'image';
  if (VIDEO_EXT_RE.test(file.name)) return 'video';
  return null;
}

/** 从剪贴板粘贴事件中取出第一个图片或视频文件（兼容资源管理器复制的文件） */
export function getClipboardMediaFile(event: ClipboardEvent): ClipboardMediaFile | null {
  const data = event.clipboardData;
  if (!data) return null;
  const items = Array.from(data.items ?? []);
  for (const item of items) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile();
    if (!file) continue;
    const kind = classifyMediaFile(file);
    if (kind) return { file, kind };
  }
  for (const file of Array.from(data.files ?? [])) {
    const kind = classifyMediaFile(file);
    if (kind) return { file, kind };
  }
  return null;
}

/** 从剪贴板粘贴事件中取出第一张图片文件（标注粘贴等仅接受图片的场景） */
export function getClipboardImageFile(event: ClipboardEvent): File | null {
  const media = getClipboardMediaFile(event);
  return media?.kind === 'image' ? media.file : null;
}
