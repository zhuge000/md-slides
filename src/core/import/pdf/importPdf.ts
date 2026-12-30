/**
 * PDF 导入：文本型页面按坐标/字号还原标题、段落、列表与表格；
 * 无文本层页面（转曲/扫描）渲染为页面图片，保证每页都能进入演示稿。
 * PDF 解析依赖 pdf.js，需运行在 Tauri WebView（浏览器环境）中。
 */
import type { PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  buildImportFrontmatter,
  DEFAULT_IMPORT_SLIDE_SIZE,
  type ImportOptions,
  type ImportResult,
  type ImportedAsset,
} from '@/core/import/types';
import { pdfPageToMarkdown, type PdfTextItem } from './pdfText';

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}

async function renderPageToJpeg(page: PDFPageProxy): Promise<Uint8Array> {
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 PDF 页面渲染画布');
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('PDF 页面编码失败'))), 'image/jpeg', 0.85);
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export async function importPdf(
  bytes: Uint8Array,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const { getDocument } = await loadPdfJs();
  const task = getDocument({
    data: bytes,
    cMapUrl: '/pdf-assets/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdf-assets/standard_fonts/',
  });
  const pdf = await task.promise;
  const assetsDirName = options.assetsDirName ?? 'imported_assets';
  const assets: ImportedAsset[] = [];
  const warnings: string[] = [];
  const pages: string[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const raw of content.items) {
        if (!('str' in raw) || !raw.str || !raw.transform) continue;
        const size = Math.hypot(raw.transform[0], raw.transform[1]) || raw.height || 12;
        items.push({
          str: raw.str,
          x: raw.transform[4],
          y: viewport.height - raw.transform[5],
          size,
        });
      }
      const markdown = pdfPageToMarkdown(items);
      if (markdown) {
        pages.push(markdown);
        continue;
      }
      const jpeg = await renderPageToJpeg(page);
      const name = `page-${pageNumber}.jpg`;
      assets.push({ name, bytes: jpeg });
      pages.push(`![](${assetsDirName}/${name})`);
      warnings.push(`第 ${pageNumber} 页无可提取文本，已按页面图片导入（不可编辑）`);
    }
  } finally {
    await task.destroy();
  }

  if (pages.length === 0) throw new Error('PDF 中没有可导入的页面');
  const frontmatter = buildImportFrontmatter(options);
  return {
    markdown: `${frontmatter}\n${pages.join('\n\n---\n\n')}\n`,
    layout: null,
    assets,
    slideSize: DEFAULT_IMPORT_SLIDE_SIZE,
    slideCount: pages.length,
    warnings,
  };
}
