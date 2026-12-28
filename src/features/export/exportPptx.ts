/**
 * 导出流程编排：逐页快照 → 生成 PPTX → 写入用户选择的位置。
 */
import { isSlideHidden, type ParsedDeck } from '@/core/markdown/parseDeck';
import type { LayoutPatch, SlideSize } from '@/core/model/types';
import { buildPptx } from '@/core/pptx/buildPptx';
import { collectDowngradeEffects } from '@/core/pptx/animationXml';
import type { SlideScene } from '@/core/pptx/scene';
import { resolveProjectAssetSrc } from '@/services/assets';
import { pickExportPath, writeExportFile } from '@/services/project';
import { captureSlideScene } from './capture';

export interface ExportInput {
  deck: ParsedDeck;
  slideSize: SlideSize;
  layout: LayoutPatch;
  projectDir: string | null;
  markdownFile: string | null;
  /** 文稿主题与字体（frontmatter），统一应用于导出 */
  theme?: string;
  font?: string;
  onProgress?: (current: number, total: number, message: string) => void;
}

export interface ExportResult {
  path: string;
  slideCount: number;
  warnings: string[];
}

function defaultExportName(markdownFile: string | null, title: string | undefined): string {
  if (markdownFile) {
    const stem = markdownFile.replace(/\.md$/i, '');
    return `${stem}.pptx`;
  }
  const safeTitle = title?.trim().replace(/[\\/:*?"<>|]/g, '_');
  return `${safeTitle || 'deck'}.pptx`;
}

export async function exportDeckToPptx(input: ExportInput): Promise<ExportResult | null> {
  const { deck, slideSize, layout, projectDir, markdownFile, theme, font, onProgress } = input;
  const slides = deck.slides
    .map((slide, index) => ({ slide, index }))
    .filter(({ index }) => !isSlideHidden(deck.meta, index));
  if (slides.length === 0) {
    throw new Error('当前没有可导出的页面');
  }

  const targetPath = await pickExportPath(defaultExportName(markdownFile, deck.meta.title));
  if (!targetPath) return null;

  const total = slides.length;
  const resolveImageSrc = (src: string) => resolveProjectAssetSrc(projectDir, src);
  const scenes: SlideScene[] = [];

  for (let position = 0; position < total; position += 1) {
    const { slide, index } = slides[position];
    onProgress?.(position + 1, total, `正在测量第 ${position + 1} / ${total} 页…`);
    const scene = await captureSlideScene({
      slide,
      size: slideSize,
      patch: layout.slides[String(index)],
      projectDir,
      resolveImageSrc,
      theme,
      font,
    });
    scenes.push(scene);
  }

  onProgress?.(total, total, '正在生成 PPTX 文件…');
  const bytes = await buildPptx(scenes, { title: deck.meta.title });

  onProgress?.(total, total, '正在写入文件…');
  await writeExportFile(targetPath, bytes);

  const animationWarnings: string[] = [];
  scenes.forEach((scene, index) => {
    const targets = scene.items
      .filter((item) => item.anim)
      .map((item) => ({ shapeId: 'x', anim: item.anim! }));
    const downgraded = Array.from(new Set(collectDowngradeEffects(targets)));
    if (downgraded.length > 0) {
      animationWarnings.push(
        `第 ${index + 1} 页动效 ${downgraded.join(' / ')} 暂不支持导出为 PowerPoint 原生效果，已降级为 fade`,
      );
    }
  });

  return {
    path: targetPath,
    slideCount: total,
    warnings: [...scenes.flatMap((scene) => scene.warnings), ...animationWarnings],
  };
}
