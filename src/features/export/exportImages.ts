/**
 * 导出逐页 PNG 图片到用户选择的文件夹。
 */
import { isSlideHidden } from '@/core/markdown/parseDeck';
import { resolveProjectAssetSrc } from '@/services/assets';
import { pickExportDirectory, writeExportFile } from '@/services/project';
import { dataUrlToBytes } from './binary';
import { captureSlideScene } from './capture';
import type { ExportInput, ExportResult } from './exportPptx';
import { renderSceneToCanvas } from './rasterScene';

function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') ? '\\' : '/';
  return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
}

function baseStem(markdownFile: string | null, title: string | undefined): string {
  if (markdownFile) return markdownFile.replace(/\.md$/i, '').replace(/[\\/:*?"<>|]/g, '_');
  const safeTitle = title?.trim().replace(/[\\/:*?"<>|]/g, '_');
  return safeTitle || 'slide';
}

export async function exportDeckToImages(input: ExportInput): Promise<ExportResult | null> {
  const { deck, slideSize, layout, projectDir, markdownFile, theme, font, onProgress } = input;
  const slides = deck.slides
    .map((slide, index) => ({ slide, index }))
    .filter(({ index }) => !isSlideHidden(deck.meta, index));
  if (slides.length === 0) throw new Error('当前没有可导出的页面');

  const dir = await pickExportDirectory();
  if (!dir) return null;

  const total = slides.length;
  const resolveImageSrc = (src: string) => resolveProjectAssetSrc(projectDir, src);
  const stem = baseStem(markdownFile, deck.meta.title);
  const warnings: string[] = [];

  for (let position = 0; position < total; position += 1) {
    const { slide, index } = slides[position];
    onProgress?.(position + 1, total, `正在导出第 ${position + 1} / ${total} 张图片…`);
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
    const canvas = await renderSceneToCanvas(scene, 2);
    const bytes = dataUrlToBytes(canvas.toDataURL('image/png'));
    const name = `${stem}-${String(position + 1).padStart(2, '0')}.png`;
    await writeExportFile(joinPath(dir, name), bytes);
  }

  return { path: dir, slideCount: total, warnings };
}
