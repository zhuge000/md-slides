/**
 * 导出 PDF：复用 PPTX 的逐页场景测量，提供两种模式：
 * - raster：高分辨率光栅化后写入 PDF，兼容性最好；
 * - vector：文字使用 PDF 标准中文字体保留为可选中文本，形状与线条为矢量绘制。
 */
import { isSlideHidden } from '@/core/markdown/parseDeck';
import { buildRasterPdf } from '@/core/pdf/rasterPdf';
import type { SlideScene } from '@/core/pptx/scene';
import { resolveProjectAssetSrc } from '@/services/assets';
import { pickPdfExportPath, writeExportFile } from '@/services/project';
import { dataUrlToBytes } from './binary';
import { captureSlideScene } from './capture';
import type { ExportInput, ExportResult } from './exportPptx';
import { renderSceneToCanvas } from './rasterScene';
import { buildVectorPdf } from './vectorPdf';

export type PdfExportMode = 'raster' | 'vector';

export interface PdfExportInput extends ExportInput {
  mode?: PdfExportMode;
}

function defaultPdfName(markdownFile: string | null, title: string | undefined): string {
  if (markdownFile) {
    const stem = markdownFile.replace(/\.md$/i, '');
    return `${stem}.pdf`;
  }
  const safeTitle = title?.trim().replace(/[\\/:*?"<>|]/g, '_');
  return `${safeTitle || 'deck'}.pdf`;
}

export async function exportDeckToPdf(input: PdfExportInput): Promise<ExportResult | null> {
  const { deck, slideSize, layout, projectDir, markdownFile, theme, font, onProgress } = input;
  const mode = input.mode ?? 'raster';
  const slides = deck.slides
    .map((slide, index) => ({ slide, index }))
    .filter(({ index }) => !isSlideHidden(deck.meta, index));
  if (slides.length === 0) {
    throw new Error('当前没有可导出的页面');
  }

  const targetPath = await pickPdfExportPath(defaultPdfName(markdownFile, deck.meta.title));
  if (!targetPath) return null;

  const total = slides.length;
  const resolveImageSrc = (src: string) => resolveProjectAssetSrc(projectDir, src);
  const warnings: string[] = [];
  const scenes: SlideScene[] = [];

  for (let position = 0; position < total; position += 1) {
    const { slide, index } = slides[position];
    onProgress?.(position + 1, total, `正在生成第 ${position + 1} / ${total} 页 PDF…`);
    const scene = await captureSlideScene({
      slide,
      size: slideSize,
      patch: layout.slides[String(index)],
      projectDir,
      resolveImageSrc,
      theme,
      font,
    });
    warnings.push(...scene.warnings);
    scenes.push(scene);
  }

  let bytes: Uint8Array;
  if (mode === 'vector') {
    onProgress?.(total, total, '正在写入矢量文字 PDF…');
    bytes = await buildVectorPdf(scenes);
  } else {
    const pages: Array<{ jpeg: Uint8Array; width: number; height: number }> = [];
    const scale = 2;
    for (let index = 0; index < scenes.length; index += 1) {
      onProgress?.(index + 1, total, `正在光栅化第 ${index + 1} / ${total} 页…`);
      const canvas = await renderSceneToCanvas(scenes[index], scale);
      const jpeg = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92));
      pages.push({ jpeg, width: canvas.width, height: canvas.height });
    }
    onProgress?.(total, total, '正在写入 PDF 文件…');
    bytes = buildRasterPdf(pages);
  }

  await writeExportFile(targetPath, bytes);

  return {
    path: targetPath,
    slideCount: total,
    warnings,
  };
}
