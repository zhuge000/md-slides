/**
 * 路径与资源地址的纯函数工具。
 * 不依赖 Tauri / DOM，便于单元测试。
 */

/** 判断是否为外部资源地址（协议或数据地址），这类地址不需要按项目目录拼接 */
export function isExternalUrl(src: string): boolean {
  return /^(?:[a-zA-Z][a-zA-Z\d+.-]*:|\/\/)/.test(src.trim());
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
