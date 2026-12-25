/** 从剪贴板粘贴事件中取出第一张图片文件 */
export function getClipboardImageFile(event: ClipboardEvent): File | null {
  const data = event.clipboardData;
  if (!data) return null;
  const items = Array.from(data.items ?? []);
  for (const item of items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  const files = Array.from(data.files ?? []);
  return files.find((file) => file.type.startsWith('image/')) ?? null;
}
