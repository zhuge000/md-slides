/**
 * 项目读写与文件监听的前端服务封装。
 * 所有 @tauri-apps 相关调用集中在这一层，供 stores / features 使用。
 */
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { ask, open, save } from '@tauri-apps/plugin-dialog';
import { decodeAssetUriPath } from '@/core/paths';
import { invokeCommand, isTauri } from './tauri';

export interface ProjectSnapshot {
  /** Markdown 文件所在目录的绝对路径 */
  dir: string;
  markdownFile: string;
  markdownPath: string;
  markdown: string;
  markdownMtimeMs: number;
  /** 同名伴随布局文件：`<stem>_layout.json` */
  layoutFile: string;
  layout: string | null;
  layoutMtimeMs: number | null;
  /** 同名伴随资源目录：`<stem>_assets` */
  assetsDir: string;
  assetsExists: boolean;
}

export interface FileChangedPayload {
  file: string;
  mtimeMs: number | null;
}

const LAST_OPEN_DIR_KEY = 'md-slides:last-open-dir';
const LAST_OPEN_FILE_KEY = 'md-slides:last-open-file';
const RECENT_FILES_KEY = 'md-slides:recent-files';
const MAX_RECENT_FILES = 20;

function directoryOf(filePath: string): string | null {
  const slashIndex = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (slashIndex < 0) return null;
  let dir = filePath.slice(0, slashIndex);
  if (!dir) return filePath.slice(0, 1);
  if (/^[A-Za-z]:$/.test(dir)) dir += filePath[slashIndex];
  return dir;
}

/** 记住最近打开的文件与目录，下次打开对话框时作为起始路径并进入历史记录 */
export function rememberMarkdownDirectory(filePath: string): void {
  const dir = directoryOf(filePath);
  try {
    localStorage.setItem(LAST_OPEN_FILE_KEY, filePath);
    if (dir) localStorage.setItem(LAST_OPEN_DIR_KEY, dir);
    const recent = getRecentMarkdownFiles().filter((path) => path !== filePath);
    recent.unshift(filePath);
    localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(recent.slice(0, MAX_RECENT_FILES)));
  } catch {
    // 存储不可用时不影响正常打开文件
  }
}

/** 最近打开过的 Markdown 文件（按时间倒序） */
export function getRecentMarkdownFiles(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RECENT_FILES_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function clearRecentMarkdownFiles(): void {
  try {
    localStorage.removeItem(RECENT_FILES_KEY);
  } catch {
    // 忽略存储不可用
  }
}

export interface DirEntryInfo {
  name: string;
  path: string;
  isDir: boolean;
}

export interface DirListing {
  dir: string;
  parent: string | null;
  entries: DirEntryInfo[];
}

/** 应用内文件选择器：读取目录下的子文件夹与 Markdown 文件；dir 为空时列出主目录 */
export function listProjectDirectory(dir: string | null): Promise<DirListing> {
  return invokeCommand<DirListing>('project_list_dir', { dir });
}

/** 打开文件选择器时的初始路径：优先上次打开的目录，其次上次文件与当前已打开文件 */
export function getInitialMarkdownDialogPath(fallbackPath?: string | null): string | null {
  try {
    const dir = localStorage.getItem(LAST_OPEN_DIR_KEY);
    if (dir) return dir;
    const file = localStorage.getItem(LAST_OPEN_FILE_KEY);
    if (file) return file;
  } catch {
    // 忽略本地存储读取失败
  }
  return fallbackPath ?? null;
}

/** 打开单个 Markdown 文件，自动查找同名 _layout.json 与 _assets 目录 */
export function readProject(path: string): Promise<ProjectSnapshot> {
  return invokeCommand<ProjectSnapshot>('project_read', { path });
}

export function saveMarkdownFile(dir: string, file: string, content: string): Promise<number> {
  return invokeCommand<number>('project_save_markdown', { dir, file, content });
}

export function saveLayoutFile(dir: string, file: string, content: string): Promise<number> {
  return invokeCommand<number>('project_save_layout', { dir, file, content });
}

/** 将项目目录加入 asset 协议允许范围，供本地图片加载 */
export function allowProjectAssets(dir: string): Promise<void> {
  return invokeCommand<void>('asset_allow_dir', { dir });
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/ogg': 'ogv',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
};

const EXT_FROM_NAME_RE = /\.(png|jpe?g|webp|gif|bmp|mp4|m4v|webm|ogv|ogg|mov)$/i;

function mediaExtension(blob: Blob): string {
  const byMime = MIME_EXT[blob.type.toLowerCase()];
  if (byMime) return byMime;
  const name = 'name' in blob && typeof blob.name === 'string' ? blob.name : '';
  const match = EXT_FROM_NAME_RE.exec(name);
  return match ? match[1].toLowerCase().replace(/^jpeg$/, 'jpg') : 'png';
}

/** 保存粘贴的图片/视频到项目同名资源目录（不存在则创建），返回项目内相对路径 */
export async function savePastedAsset(
  dir: string,
  assetsDir: string,
  blob: Blob,
): Promise<string> {
  if (!isTauri()) {
    throw new Error('粘贴图片或视频需要在桌面应用中使用（请通过 pnpm tauri dev 启动）');
  }
  const ext = mediaExtension(blob);
  const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
  return invokeCommand<string>('asset_save_image', { dir, assetsDir, data: bytes, ext });
}

/** 兼容旧调用名 */
export const savePastedImage = savePastedAsset;

/** 读取项目内图片并返回 data URL（导出 PPTX 内嵌图片） */
export function readProjectAssetDataUrl(dir: string, relative: string): Promise<string> {
  return invokeCommand<string>('project_read_asset_data_url', {
    dir,
    relative: decodeAssetUriPath(relative),
  });
}

export function startProjectWatch(dir: string, files: string[]): Promise<void> {
  return invokeCommand<void>('watch_start', { dir, files });
}

export function stopProjectWatch(): Promise<void> {
  return invokeCommand<void>('watch_stop');
}

/** 监听项目文件外部变化；非 Tauri 环境返回空取消函数 */
export async function onProjectFileChanged(
  handler: (payload: FileChangedPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<FileChangedPayload>('project-file-changed', (event) => handler(event.payload));
}

/** 系统保存对话框，用于导出 PPTX 等文件 */
export async function pickExportPath(defaultName: string): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('导出需要在桌面应用中使用');
  }
  return save({
    title: '导出 PPTX',
    defaultPath: defaultName,
    filters: [{ name: 'PowerPoint 演示文稿', extensions: ['pptx'] }],
  });
}

/** 跨平台确认弹窗（桌面端用原生对话框） */
export async function confirmAction(message: string, title = '确认'): Promise<boolean> {
  if (isTauri()) {
    return ask(message, { title, kind: 'warning' });
  }
  return window.confirm(message);
}

export async function pickNewMarkdownPath(defaultName: string): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('新建演示文件需要在桌面应用中使用');
  }
  return save({
    title: '新建演示文稿',
    defaultPath: defaultName,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  });
}

export async function pickHtmlExportPath(defaultName: string): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('导出需要在桌面应用中使用');
  }
  return save({
    title: '导出静态 HTML',
    defaultPath: defaultName,
    filters: [{ name: 'HTML 网页', extensions: ['html'] }],
  });
}

export async function pickZipExportPath(defaultName: string): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('打包项目需要在桌面应用中使用');
  }
  return save({
    title: '打包项目 ZIP',
    defaultPath: defaultName,
    filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
  });
}

/** 选择图片导出文件夹（逐页 PNG） */
export async function pickExportDirectory(): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('导出图片需要在桌面应用中使用');
  }
  const selected = await open({
    title: '选择图片导出文件夹',
    directory: true,
    multiple: false,
  });
  return typeof selected === 'string' ? selected : null;
}

/** 选择用于重新链接的图片文件 */
export async function pickImageFile(): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('重新链接图片需要在桌面应用中使用');
  }
  const selected = await open({
    title: '选择图片文件',
    multiple: false,
    directory: false,
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

/** 资源目录文件列表（返回 `assetsDir/file` 相对路径） */
export function listProjectAssets(dir: string, assetsDir: string): Promise<string[]> {
  return invokeCommand<string[]>('assets_list', { dir, assetsDir });
}

/** 清理资源目录中未引用的图片，返回被删除的文件 */
export function cleanUnusedProjectAssets(
  dir: string,
  assetsDir: string,
  referenced: string[],
): Promise<string[]> {
  return invokeCommand<string[]>('assets_clean_unused', { dir, assetsDir, referenced });
}

/** 把外部图片复制进资源目录并返回新相对路径 */
/** 选择要重新链接的资源文件（图片或视频） */
export async function pickAssetFile(): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('重新链接资源需要在桌面应用中使用');
  }
  const selected = await open({
    title: '选择资源文件',
    multiple: false,
    directory: false,
    filters: [
      {
        name: '图片或视频',
        extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'mp4', 'webm', 'mov'],
      },
    ],
  });
  return typeof selected === 'string' ? selected : null;
}

export function importProjectAssetFile(
  dir: string,
  assetsDir: string,
  sourcePath: string,
): Promise<string> {
  return invokeCommand<string>('asset_import_file', { dir, assetsDir, sourcePath });
}

/** 写入文本文件（HTML / Markdown 等） */
export function writeTextExportFile(path: string, text: string): Promise<void> {
  return writeExportFile(path, new TextEncoder().encode(text));
}

export async function pickPdfExportPath(defaultName: string): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('导出需要在桌面应用中使用');
  }
  return save({
    title: '导出 PDF',
    defaultPath: defaultName,
    filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
  });
}


/** 将二进制内容写入用户选择的路径 */
export function writeExportFile(path: string, bytes: Uint8Array): Promise<void> {
  return invokeCommand<void>('export_write_file', { path, bytes: Array.from(bytes) });
}

/** 选择要导入的文档（PPTX / DOCX / PDF） */
export async function pickImportSourceFile(): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('导入需要在桌面应用中使用');
  }
  const selected = await open({
    title: '导入文档',
    multiple: false,
    directory: false,
    filters: [{ name: 'PPTX / DOCX / PDF 文档', extensions: ['pptx', 'docx', 'pdf'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

/** 选择导入后 Markdown 的保存位置 */
export async function pickImportMarkdownPath(defaultPath: string): Promise<string | null> {
  if (!isTauri()) {
    throw new Error('导入需要在桌面应用中使用');
  }
  return save({
    title: '保存导入的 Markdown',
    defaultPath,
    filters: [{ name: 'Markdown', extensions: ['md'] }],
  });
}

/** 读取系统对话框选择的源文件字节 */
export async function readImportFile(path: string): Promise<Uint8Array> {
  const data = await invokeCommand<number[]>('import_read_pptx', { path });
  return new Uint8Array(data);
}

/** 写入导入生成的 Markdown + layout.json + 资源目录 */
export function writeImportedProject(
  markdownPath: string,
  markdown: string,
  layout: string,
  assets: Array<{ name: string; bytes: Uint8Array }>,
): Promise<void> {
  return invokeCommand<void>('import_write_project', {
    markdownPath,
    markdown,
    layout,
    assets: assets.map((asset) => ({ name: asset.name, data: Array.from(asset.bytes) })),
  });
}
