/**
 * 路径与资源地址的纯函数工具。
 * 不依赖 Tauri / DOM，便于单元测试。
 */

/** 判断是否为外部资源地址（协议或数据地址），这类地址不需要按项目目录拼接 */
export function isExternalUrl(src: string): boolean {
  return /^(?:[a-zA-Z][a-zA-Z\d+.-]*:|\/\/)/.test(src.trim());
}

/**
 * 把渲染层/URI 形式的资源路径还原为文件系统相对路径。
 *
 * Markdown → hast 会经 micromark 的 normalizeUri 把非 ASCII 字符（中文、全角符号等）
 * 百分号编码；而项目资源在磁盘上是 UTF-8 原文，且 convertFileSrc 还会再编码一次。
 * 若不还原，中文路径会变成双重编码地址，且无法与按原文收集的 data URL 缓存键匹配。
 * 只解码一次（跳过已有编码序列是 normalizeUri 的职责），解码失败时保留原值。
 */
export function decodeAssetUriPath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || !/%[0-9a-fA-F]{2}/.test(trimmed)) return trimmed;
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

/** 统一使用正斜杠，并去掉开头的 `./` 与多余斜杠 */
function normalizeRelative(relative: string): string {
  return relative
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

/**
 * 将项目内相对路径拼接到项目目录绝对路径上。
 * 自动适配 Windows 反斜杠目录分隔符。
 */
export function joinProjectPath(projectDir: string, relative: string): string {
  const base = projectDir.replace(/[\\/]+$/, '');
  const clean = normalizeRelative(relative);
  if (!clean) return base;
  const separator = projectDir.includes('\\') ? '\\' : '/';
  return `${base}${separator}${clean.split('/').join(separator)}`;
}
