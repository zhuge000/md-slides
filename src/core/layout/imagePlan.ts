/**
 * 计算一页里哪些 Markdown 图片已被转为自由图片元素，需要从流式内容中隐藏。
 * 匹配依据是“图片 src + 同 src 出现序号”，而不是块 ID，
 * 这样在图片紧贴的上下行增删文字导致块 ID/类型变化时也不会重复显示。
 */
import { getBlockImages, type ParsedSlide } from '@/core/markdown/parseDeck';
import type { BlockType, SlidePatch } from '@/core/model/types';

export interface MarkdownImageTarget {
  /** `${src}#${occurrence}` */
  key: string;
  blockId: string;
  blockType: BlockType;
  /** 在该块所有图片中的顺序（与渲染出的 img 顺序一致） */
  ordinal: number;
  src: string;
  alt: string;
  occurrence: number;
}

export interface SlideImagePlan {
  /** blockId -> 需要隐藏的图片序号 */
  hiddenByBlock: Map<string, number[]>;
  /** 仍显示在 Markdown 流式内容里的图片（可转为自由元素） */
  visibleImages: MarkdownImageTarget[];
}

export function planSlideImageHiding(slide: ParsedSlide, patch?: SlidePatch): SlideImagePlan {
  const promotedKeys = new Set<string>();
  for (const element of patch?.elements ?? []) {
    if (element.type !== 'image' || !element.sourceBlockId) continue;
    promotedKeys.add(`${element.src}#${element.sourceOccurrence ?? 0}`);
  }

  const hiddenBlocks = new Set(patch?.hiddenBlocks ?? []);
  const occurrences = new Map<string, number>();
  const hiddenByBlock = new Map<string, number[]>();
  const visibleImages: MarkdownImageTarget[] = [];

  for (const block of slide.blocks) {
    const images = getBlockImages(block);
    if (images.length === 0) continue;
    const blockHidden = hiddenBlocks.has(block.id);
    const hiddenOrdinals: number[] = [];
    images.forEach((image, ordinal) => {
      const occurrence = occurrences.get(image.src) ?? 0;
      occurrences.set(image.src, occurrence + 1);
      const key = `${image.src}#${occurrence}`;
      const promoted = promotedKeys.has(key);
      if (promoted) {
        hiddenOrdinals.push(ordinal);
      } else if (!blockHidden) {
        visibleImages.push({
          key,
          blockId: block.id,
          blockType: block.type,
          ordinal,
          src: image.src,
          alt: image.alt,
          occurrence,
        });
      }
    });
    if (hiddenOrdinals.length > 0) hiddenByBlock.set(block.id, hiddenOrdinals);
  }

  return { hiddenByBlock, visibleImages };
}
