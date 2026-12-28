/**
 * 导出静态 HTML：每页渲染为高清图片并内嵌到一个自包含 HTML 文件中。
 */
import { isSlideHidden } from '@/core/markdown/parseDeck';
import { t } from '@/i18n';
import { resolveProjectAssetSrc } from '@/services/assets';
import { pickHtmlExportPath, writeTextExportFile } from '@/services/project';
import { captureSlideScene } from './capture';
import type { ExportInput, ExportResult } from './exportPptx';
import { renderSceneToCanvas } from './rasterScene';

function defaultHtmlName(markdownFile: string | null, title: string | undefined): string {
  if (markdownFile) return `${markdownFile.replace(/\.md$/i, '')}.html`;
  const safeTitle = title?.trim().replace(/[\\/:*?"<>|]/g, '_');
  return `${safeTitle || 'deck'}.html`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function exportDeckToHtml(input: ExportInput): Promise<ExportResult | null> {
  const { deck, slideSize, layout, projectDir, markdownFile, theme, font, onProgress } = input;
  const slides = deck.slides
    .map((slide, index) => ({ slide, index }))
    .filter(({ index }) => !isSlideHidden(deck.meta, index));
  if (slides.length === 0) throw new Error('当前没有可导出的页面');

  const title = deck.meta.title?.trim() || t('app.name');
  const targetPath = await pickHtmlExportPath(defaultHtmlName(markdownFile, deck.meta.title));
  if (!targetPath) return null;

  const total = slides.length;
  const resolveImageSrc = (src: string) => resolveProjectAssetSrc(projectDir, src);
  const warnings: string[] = [];
  const images: string[] = [];

  for (let position = 0; position < total; position += 1) {
    const { slide, index } = slides[position];
    onProgress?.(position + 1, total, `正在渲染第 ${position + 1} / ${total} 页…`);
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
    images.push(canvas.toDataURL('image/jpeg', 0.94));
  }

  const slideSections = images
    .map(
      (dataUrl, index) =>
        `    <section class="slide" id="slide-${index + 1}"><img src="${dataUrl}" alt="Slide ${
          index + 1
        }" /></section>`,
    )
    .join('\n');

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #0b0d12; color: #e2e8f0; font-family: 'Microsoft YaHei', 'PingFang SC', system-ui, -apple-system, sans-serif; }
    .deck { display: flex; flex-direction: column; align-items: center; gap: 24px; padding: 32px 16px 64px; }
    .slide { width: min(1280px, 100%); aspect-ratio: ${slideSize.w} / ${slideSize.h}; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45); }
    .slide img { display: block; width: 100%; height: 100%; object-fit: contain; }
    .deck-foot { font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <main class="deck">
${slideSections}
    <div class="deck-foot">${total} slides · exported from ${escapeHtml(t('app.name'))}</div>
  </main>
</body>
</html>
`;

  await writeTextExportFile(targetPath, html);
  return { path: targetPath, slideCount: total, warnings };
}
