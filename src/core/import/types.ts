/**
 * 文档导入的统一结果类型。
 * PPTX 导入还会生成坐标覆盖（layout）；DOCX / PDF 以内容为主，layout 为 null。
 */
import type { LayoutPatch, SlideSize } from '@/core/model/types';

export interface ImportedAsset {
  name: string;
  bytes: Uint8Array;
}

export interface ImportOptions {
  title?: string;
  assetsDirName?: string;
  theme?: string;
  font?: string;
}

export interface ImportResult {
  markdown: string;
  layout: LayoutPatch | null;
  assets: ImportedAsset[];
  slideSize: SlideSize;
  slideCount: number;
  warnings: string[];
}

export const DEFAULT_IMPORT_SLIDE_SIZE: SlideSize = { w: 1280, h: 720 };

export function buildImportFrontmatter(
  options: ImportOptions,
  aspect = '16:9',
): string {
  const titleLine = options.title ? `title: ${JSON.stringify(options.title)}\n` : '';
  const themeLine = options.theme ? `theme: ${JSON.stringify(options.theme)}\n` : '';
  const fontLine = options.font ? `font: ${JSON.stringify(options.font)}\n` : '';
  return `---\n${titleLine}${themeLine}${fontLine}aspect: ${aspect}\n---\n`;
}
