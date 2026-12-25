import { describe, expect, it } from 'vitest';
import { parseDeck } from '@/core/markdown/parseDeck';
import type { ImageElement, SlidePatch } from '@/core/model/types';
import { planSlideImageHiding } from './imagePlan';

function imageElement(src: string, sourceBlockId: string, sourceOccurrence = 0): ImageElement {
  return {
    id: 'el_img',
    type: 'image',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    src,
    fit: 'contain',
    z: 1,
    sourceBlockId,
    sourceOccurrence,
  };
}

describe('planSlideImageHiding', () => {
  it('图片紧贴上下列表文字时，仍按 src 隐藏原图且不隐藏整块文字', () => {
    const deck = parseDeck(
      ['# 页面', '', '- 第一项', '- 第二项', '![图片](demo_assets/pasted.png)'].join('\n'),
    );
    const slide = deck.slides[0];
    const listBlock = slide.blocks.find((block) => block.type === 'list');
    expect(listBlock).toBeTruthy();
    const patch: SlidePatch = {
      mode: 'frozen',
      elements: [imageElement('demo_assets/pasted.png', listBlock!.id)],
    };

    const plan = planSlideImageHiding(slide, patch);
    expect(plan.hiddenByBlock.get(listBlock!.id)).toEqual([0]);
    expect(plan.visibleImages).toEqual([]);
  });

  it('在图片紧邻行增加文字导致块 ID/类型变化后，原图仍被隐藏，不重复显示', () => {
    const alone = parseDeck('# 页\n\n![图](demo_assets/a.png)');
    const adjacentText = parseDeck('# 页\n\n文字说明\n![图](demo_assets/a.png)');
    const patch: SlidePatch = {
      mode: 'frozen',
      elements: [imageElement('demo_assets/a.png', alone.slides[0].blocks[1].id)],
    };
    const slide = adjacentText.slides[0];
    const paragraph = slide.blocks.find((block) => block.type === 'paragraph');
    expect(paragraph).toBeTruthy();

    const plan = planSlideImageHiding(slide, patch);
    expect(plan.hiddenByBlock.get(paragraph!.id)).toEqual([0]);
    expect(plan.visibleImages).toEqual([]);
  });

  it('未转为自由元素的段落/列表图片仍可被 overlay 命中', () => {
    const deck = parseDeck('# 页\n\n文字 ![图](demo_assets/a.png)\n\n- 项 ![图2](demo_assets/b.png)');
    const slide = deck.slides[0];
    const plan = planSlideImageHiding(slide, undefined);
    expect(plan.hiddenByBlock.size).toBe(0);
    expect(plan.visibleImages).toHaveLength(2);
    expect(plan.visibleImages[0]).toMatchObject({
      src: 'demo_assets/a.png',
      occurrence: 0,
      ordinal: 0,
      blockType: 'paragraph',
    });
    expect(plan.visibleImages[1]).toMatchObject({
      src: 'demo_assets/b.png',
      occurrence: 0,
      ordinal: 0,
      blockType: 'list',
    });
  });

  it('同 src 多张图片按出现序号分别隐藏', () => {
    const deck = parseDeck(
      ['# 页', '', '![一](demo_assets/a.png)', '', '文字', '![二](demo_assets/a.png)'].join('\n'),
    );
    const slide = deck.slides[0];
    const patch: SlidePatch = {
      mode: 'frozen',
      elements: [imageElement('demo_assets/a.png', 'blk_any_0', 1)],
    };
    const plan = planSlideImageHiding(slide, patch);
    const remaining = plan.visibleImages.map((image) => image.occurrence);
    expect(remaining).toEqual([0]);
    expect(Array.from(plan.hiddenByBlock.values()).flat()).toEqual([0]);
  });
});
