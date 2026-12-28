/**
 * A4 打印 PDF：只按 Markdown 预览模式渲染的连续内容流式排版，
 * 忽略 --- 分页、幻灯片主题、标注、动画与 _layout.json。
 */
import { paginateHeights, stripDeckSyntax, toXhtml } from '@/core/markdown/a4Document';
import { removeHiddenSlides } from '@/core/markdown/pageOps';
import { t } from '@/i18n';
import { buildRasterPdf, type PdfPageImage } from '@/core/pdf/rasterPdf';
import { renderBlockToHtml } from '@/renderer/blocks/renderBlockHtml';
import { resolveProjectAssetSrc } from '@/services/assets';
import { pickPdfExportPath, readProjectAssetDataUrl, writeExportFile } from '@/services/project';
import type { ExportResult } from './exportPptx';
import { dataUrlToBytes } from './binary';

/** A4 210×297mm，按 CSS 96dpi 展开为 794×1123px，四周留白 14mm */
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;
export const A4_MARGIN_PX = 53;
export const A4_CONTENT_WIDTH_PX = A4_WIDTH_PX - A4_MARGIN_PX * 2;
export const A4_CONTENT_HEIGHT_PX = A4_HEIGHT_PX - A4_MARGIN_PX * 2;
export const A4_PAGE_WIDTH_PT = 595.28;
export const A4_PAGE_HEIGHT_PT = 841.89;

/** 与编辑器显示设置共用：字号（px）与行距（倍数）同时决定 A4 打印排版 */
export interface A4TextStyle {
  fontSize: number;
  lineHeight: number;
}

export const DEFAULT_A4_TEXT_STYLE: A4TextStyle = { fontSize: 14, lineHeight: 1.45 };

/** 预览、测量与 PDF 光栅化共用同一份样式，保证所见即所得 */
export function a4PrintCss(
  scope: string,
  style: A4TextStyle = DEFAULT_A4_TEXT_STYLE,
): string {
  return `
${scope} {
  box-sizing: border-box;
  color: #111827;
  font-family: 'Microsoft YaHei', 'PingFang SC', system-ui, -apple-system, sans-serif;
  font-size: ${style.fontSize}px;
  line-height: ${style.lineHeight};
  word-break: break-word;
}
${scope} > * {
  margin: 0 0 10px;
}
${scope} > *:last-child {
  margin-bottom: 0;
}
${scope} h1, ${scope} h2, ${scope} h3, ${scope} h4, ${scope} h5, ${scope} h6 {
  color: #111827;
  font-weight: 700;
  line-height: 1.35;
}
${scope} h1 { font-size: 1.7em; }
${scope} h2 { font-size: 1.43em; }
${scope} h3 { font-size: 1.21em; }
${scope} h4, ${scope} h5, ${scope} h6 { font-size: 1.07em; }
${scope} p, ${scope} li { white-space: pre-wrap; }
${scope} ul, ${scope} ol { padding-left: 26px; }
${scope} li { margin: 2px 0; }
${scope} a { color: #2563eb; }
${scope} img {
  display: block;
  max-width: 100%;
  max-height: 580px;
  margin: 6px auto;
  object-fit: contain;
  border-radius: 4px;
}
${scope} pre {
  margin: 0 0 10px;
  padding: 10px 12px;
  background: #f6f8fa;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  font-size: 0.86em;
  line-height: 1.55;
  font-family: 'Consolas', 'SF Mono', Menlo, monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
${scope} pre code {
  padding: 0;
  background: transparent;
  color: inherit;
  font-size: inherit;
  font-family: inherit;
}
${scope} :not(pre) > code {
  padding: 1px 5px;
  background: #eef2ff;
  color: #1e3a8a;
  border-radius: 4px;
  font-size: 0.86em;
  font-family: 'Consolas', 'SF Mono', Menlo, monospace;
}
${scope} blockquote {
  padding: 6px 12px;
  border-left: 3px solid #cbd5e1;
  border-radius: 0 6px 6px 0;
  background: #f8fafc;
  color: #475569;
}
${scope} blockquote p { margin: 0; }
${scope} table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.86em;
  line-height: 1.5;
}
${scope} th, ${scope} td {
  border: 1px solid #d1d5db;
  padding: 5px 8px;
  text-align: left;
}
${scope} th { background: #f3f4f6; font-weight: 600; }
${scope} hr { border: none; border-top: 1px solid #e5e7eb; }
${scope} .katex-display {
  margin: 6px 0;
  overflow-x: auto;
  overflow-y: hidden;
}
`.trim();
}

export function a4SheetCss(style: A4TextStyle = DEFAULT_A4_TEXT_STYLE): string {
  return `${a4PrintCss('.a4-print-sheet', style)}
.a4-print-sheet {
  width: ${A4_WIDTH_PX}px;
  height: ${A4_HEIGHT_PX}px;
  padding: ${A4_MARGIN_PX}px;
  background: #ffffff;
  overflow: hidden;
}`;
}

export interface A4PrintOptions {
  projectDir: string | null;
  markdownFile: string | null;
  title?: string;
  resolveImageSrc?: (src: string) => string;
  onProgress?: (message: string) => void;
  warnImage?: (src: string) => void;
  /** 编辑器字号/行距，决定 A4 排版与分页 */
  textStyle?: A4TextStyle;
}

export interface A4PrintDocument {
  pages: string[];
  css: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

async function inlineImages(
  host: HTMLElement,
  options: A4PrintOptions,
  srcToRelative: Map<string, string>,
): Promise<void> {
  const images = Array.from(host.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      const src = img.getAttribute('src') ?? '';
      if (!src || src.startsWith('data:')) return;
      const relative = srcToRelative.get(src);
      let data: string | null = null;
      if (relative && options.projectDir) {
        try {
          data = await readProjectAssetDataUrl(options.projectDir, relative);
        } catch {
          // 回退到 fetch
        }
      }
      if (!data) {
        try {
          const response = await fetch(src);
          if (response.ok) data = await blobToDataUrl(await response.blob());
        } catch {
          // 下方统一提示
        }
      }
      if (data) img.setAttribute('src', data);
      else options.warnImage?.(relative ?? src);
    }),
  );
}

async function waitForImages(host: HTMLElement): Promise<void> {
  const images = Array.from(host.querySelectorAll('img'));
  await Promise.all(
    images.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3000);
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        img.addEventListener('load', finish, { once: true });
        img.addEventListener('error', finish, { once: true });
      });
    }),
  );
}

/** 把 Markdown 渲染成按 A4 内容宽度流式分页的 HTML 页面列表 */
export async function layoutA4Document(
  markdown: string,
  options: A4PrintOptions,
): Promise<A4PrintDocument> {
  const source = stripDeckSyntax(removeHiddenSlides(markdown));
  const textStyle = options.textStyle ?? DEFAULT_A4_TEXT_STYLE;
  const srcToRelative = new Map<string, string>();
  const resolveImageSrc = options.resolveImageSrc
    ? (src: string) => {
        const resolved = options.resolveImageSrc?.(src) ?? src;
        srcToRelative.set(resolved, src);
        return resolved;
      }
    : (src: string) => {
        const resolved = resolveProjectAssetSrc(options.projectDir, src);
        srcToRelative.set(resolved, src);
        return resolved;
      };
  const html = renderBlockToHtml(source, { resolveImageSrc });

  const host = document.createElement('div');
  host.className = 'a4-print-measure';
  host.style.cssText = [
    'position:fixed',
    'left:-20000px',
    'top:0',
    `width:${A4_CONTENT_WIDTH_PX}px`,
    'opacity:0',
    'pointer-events:none',
    'z-index:-1',
  ].join(';');
  const style = document.createElement('style');
  style.textContent = a4PrintCss('.a4-print-measure', textStyle);
  host.appendChild(style);
  const content = document.createElement('div');
  content.innerHTML = html;
  host.appendChild(content);
  document.body.appendChild(host);

  try {
    await inlineImages(content, options, srcToRelative);
    await waitForImages(content);
    try {
      await document.fonts?.ready;
    } catch {
      // 字体未就绪时继续使用系统回退字体
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const blocks = Array.from(content.children) as HTMLElement[];
    const heights = blocks.map((block) => {
      const rect = block.getBoundingClientRect();
      const style = getComputedStyle(block);
      return rect.height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
    });
    const pageIndices = paginateHeights(heights, A4_CONTENT_HEIGHT_PX, 0);
    return {
      pages: pageIndices.map((indices) =>
        indices.map((index) => blocks[index].outerHTML).join(''),
      ),
      css: a4SheetCss(textStyle),
    };
  } finally {
    host.remove();
  }
}

/** 用 SVG foreignObject 把单页 A4 HTML 光栅化为 JPEG（不依赖第三方库） */
async function rasterizeA4Page(
  pageHtml: string,
  css: string,
  scale = 2,
): Promise<PdfPageImage> {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${A4_WIDTH_PX}" height="${A4_HEIGHT_PX}" ` +
    `viewBox="0 0 ${A4_WIDTH_PX} ${A4_HEIGHT_PX}">` +
    `<foreignObject x="0" y="0" width="${A4_WIDTH_PX}" height="${A4_HEIGHT_PX}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" class="a4-print-sheet">` +
    `<style>${css}</style>${toXhtml(pageHtml)}</div>` +
    `</foreignObject></svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A4 页面渲染失败'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(A4_WIDTH_PX * scale);
  canvas.height = Math.round(A4_HEIGHT_PX * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 A4 渲染画布');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return {
    jpeg: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92)),
    width: canvas.width,
    height: canvas.height,
  };
}

function defaultA4Name(markdownFile: string | null, title: string | undefined): string {
  if (markdownFile) return `${markdownFile.replace(/\.md$/i, '')}_A4.pdf`;
  const safe = title?.trim().replace(/[\\/:*?"<>|]/g, '_');
  return `${safe || 'deck'}_A4.pdf`;
}

/** 排版、光栅化并保存 A4 PDF */
export async function exportA4PrintPdf(
  markdown: string,
  options: A4PrintOptions,
): Promise<ExportResult | null> {
  const targetPath = await pickPdfExportPath(
    defaultA4Name(options.markdownFile, options.title),
  );
  if (!targetPath) return null;
  options.onProgress?.('正在排版 A4 页面…');
  const document = await layoutA4Document(markdown, options);
  if (document.pages.length === 0) throw new Error(t('a4.empty'));
  const pages: PdfPageImage[] = [];
  for (let index = 0; index < document.pages.length; index += 1) {
    options.onProgress?.(`正在生成第 ${index + 1} / ${document.pages.length} 页…`);
    pages.push(await rasterizeA4Page(document.pages[index], document.css, 2));
  }
  const bytes = buildRasterPdf(pages, {
    pageWidth: A4_PAGE_WIDTH_PT,
    pageHeight: A4_PAGE_HEIGHT_PT,
  });
  await writeExportFile(targetPath, bytes);
  return { path: targetPath, slideCount: document.pages.length, warnings: [] };
}
