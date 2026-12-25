import { describe, expect, it } from 'vitest';
import { parseDeck } from '@/core/markdown/parseDeck';
import { createEmptyLayout } from '@/core/patch/layout';
import { planSlideImageHiding } from './imagePlan';
import { rebindLayout } from './rebind';

describe('rebindLayout', () => {
  it('修改引用块文字后仍把覆盖坐标绑定到同一位置的新块', () => {
    const oldDeck = parseDeck('# 标题\n\n> 引用 A\n');
    const newDeck = parseDeck('# 标题\n\n> 引用 B\n');
    const layout = createEmptyLayout({ w: 1280, h: 720 });
    const oldQuoteId = oldDeck.slides[0].blocks[1].id;
    layout.slides['0'] = {
      mode: 'frozen',
      boxes: { [oldQuoteId]: { x: 80, y: 200, w: 600, h: 120 } },
    };

    const result = rebindLayout(layout, oldDeck, newDeck);
    const newQuoteId = newDeck.slides[0].blocks[1].id;
    expect(result.changed).toBe(true);
    expect(result.layout.slides['0'].boxes?.[newQuoteId]).toEqual({
      x: 80,
      y: 200,
      w: 600,
      h: 120,
    });
    expect(result.layout.slides['0'].boxes?.[oldQuoteId]).toBeUndefined();
  });

  it('刷新时回收旧版整页冻结留下的文字块坐标', () => {
    const deck = parseDeck('# 标题\n\n段落\n');
    const layout = createEmptyLayout({ w: 1280, h: 720 });
    const headingId = deck.slides[0].blocks[0].id;
    layout.slides['0'] = {
      mode: 'frozen',
      boxes: { [headingId]: { x: 80, y: 64, w: 600, h: 90 } },
    };

    const result = rebindLayout(layout, deck, parseDeck('# 标题\n\n段落\n'));
    expect(result.changed).toBe(true);
    expect(result.layout.slides['0'].boxes).toEqual({});
  });

  it('内容未变且只有浮动块坐标时返回原布局且不标记改动', () => {
    const deck = parseDeck('# 标题\n\n> 引用\n');
    const layout = createEmptyLayout({ w: 1280, h: 720 });
    const quoteId = deck.slides[0].blocks[1].id;
    layout.slides['0'] = {
      mode: 'frozen',
      boxes: { [quoteId]: { x: 80, y: 64, w: 600, h: 90 } },
    };

    const result = rebindLayout(layout, deck, parseDeck('# 标题\n\n> 引用\n'));
    expect(result.changed).toBe(false);
    expect(result.layout).toBe(layout);
  });

  it('迁移隐藏图片块与自由图片元素的来源块 ID', () => {
    const oldDeck = parseDeck('# 标题\n\n![旧图](demo_assets/a.png)\n');
    const newDeck = parseDeck('# 标题\n\n![新图](demo_assets/a.png)\n');
    const oldImageId = oldDeck.slides[0].blocks[1].id;
    const newImageId = newDeck.slides[0].blocks[1].id;
    expect(newImageId).not.toBe(oldImageId);

    const layout = createEmptyLayout({ w: 1280, h: 720 });
    layout.slides['0'] = {
      mode: 'frozen',
      hiddenBlocks: [oldImageId],
      elements: [
        {
          id: 'el_img_1',
          type: 'image',
          x: 10,
          y: 20,
          w: 100,
          h: 80,
          src: 'demo_assets/a.png',
          z: 1,
          sourceBlockId: oldImageId,
        },
      ],
    };

    const result = rebindLayout(layout, oldDeck, newDeck);
    expect(result.changed).toBe(true);
    expect(result.layout.slides['0'].hiddenBlocks).toEqual([newImageId]);
    const element = result.layout.slides['0'].elements?.[0];
    expect(element?.type === 'image' ? element.sourceBlockId : null).toBe(newImageId);
  });

  it('编辑过程中第一张图暂时变成段落时不会把绑定错误迁移到第二张图', () => {
    const oldDeck = parseDeck('# 标题\n\n![图 1](a.png)\n\n![图 2](b.png)\n');
    const [heading, img1, img2] = oldDeck.slides[0].blocks;
    const layout = createEmptyLayout({ w: 1280, h: 720 });
    layout.slides['0'] = {
      mode: 'frozen',
      hiddenBlocks: [img1.id, img2.id],
      elements: [
        {
          id: 'el_img_1',
          type: 'image',
          x: 10,
          y: 20,
          w: 100,
          h: 80,
          src: 'a.png',
          z: 1,
          sourceBlockId: img1.id,
        },
        {
          id: 'el_img_2',
          type: 'image',
          x: 200,
          y: 20,
          w: 100,
          h: 80,
          src: 'b.png',
          z: 2,
          sourceBlockId: img2.id,
        },
      ],
    };
    void heading;

    // 模拟编辑过程中第一张图所在行临时变成普通段落：
    // 源图消失时回收它的派生元素，但绝不迁移到第二张图上
    const midDeck = parseDeck('# 标题\n\n图 1 说明\n\n![图 2](b.png)\n');
    const midResult = rebindLayout(layout, oldDeck, midDeck);
    expect(midResult.changed).toBe(true);
    expect(midResult.layout.slides['0'].hiddenBlocks).toEqual([img2.id]);
    const midElements = midResult.layout.slides['0'].elements ?? [];
    expect(midElements).toHaveLength(1);
    expect(midElements[0].type === 'image' ? midElements[0].sourceBlockId : null).toBe(img2.id);

    // 恢复成两张图片后，第二张图的绑定仍保持正确
    const restoredDeck = parseDeck('# 标题\n\n![图 1](a.png)\n\n![图 2](b.png)\n');
    const restored = rebindLayout(midResult.layout, midDeck, restoredDeck);
    expect(restored.changed).toBe(false);
    expect(restored.layout.slides['0'].hiddenBlocks).toEqual([img2.id]);
  });

  it('删除源图片块后不再误绑到相邻图片，并回收派生元素', () => {
    const oldDeck = parseDeck('# 标题\n\n![图 1](1.png)\n\n![动图](motion.gif)\n');
    const newDeck = parseDeck('# 标题\n\n![动图](motion.gif)\n');
    const img1 = oldDeck.slides[0].blocks[1];
    const gif = oldDeck.slides[0].blocks[2];
    expect(newDeck.slides[0].blocks[1].id).toBe(gif.id);

    const layout = createEmptyLayout({ w: 1280, h: 720 });
    layout.slides['0'] = {
      mode: 'frozen',
      hiddenBlocks: [img1.id],
      elements: [
        {
          id: 'el_img_1',
          type: 'image',
          x: 10,
          y: 20,
          w: 100,
          h: 80,
          src: '1.png',
          z: 1,
          sourceBlockId: img1.id,
        },
      ],
    };

    const result = rebindLayout(layout, oldDeck, newDeck);
    expect(result.changed).toBe(true);
    expect(result.layout.slides['0'].hiddenBlocks).toBeUndefined();
    expect(result.layout.slides['0'].elements).toBeUndefined();
    const plan = planSlideImageHiding(newDeck.slides[0], result.layout.slides['0']);
    expect(plan.visibleImages.map((image) => image.src)).toEqual(['motion.gif']);
    expect(plan.hiddenByBlock.size).toBe(0);
  });

  it('删除块后清理 json 里失效的坐标与动画目标', () => {
    const oldDeck = parseDeck('# 标题\n\n段落\n');
    const newDeck = parseDeck('# 标题\n');
    const layout = createEmptyLayout({ w: 1280, h: 720 });
    const oldParagraphId = oldDeck.slides[0].blocks[1].id;
    layout.slides['0'] = {
      mode: 'frozen',
      boxes: { [oldParagraphId]: { x: 80, y: 200, w: 600, h: 120 } },
      blockAnims: {
        [oldParagraphId]: { in: { effect: 'fade', trigger: 'click', durationMs: 500 } },
      },
      animOrder: [`block:${oldParagraphId}`, 'element:el_keep'],
      elements: [
        {
          id: 'el_keep',
          type: 'shape',
          shape: 'roundRect',
          x: 10,
          y: 10,
          w: 100,
          h: 60,
          fill: 'none',
          stroke: { color: '#e8463a', width: 3, dash: 'solid' },
          radius: 8,
          rotation: 0,
          z: 1,
        },
      ],
    };

    const result = rebindLayout(layout, oldDeck, newDeck);
    expect(result.changed).toBe(true);
    expect(result.layout.slides['0'].boxes).toEqual({});
    expect(result.layout.slides['0'].blockAnims).toBeUndefined();
    expect(result.layout.slides['0'].animOrder).toEqual(['element:el_keep']);
    expect(result.layout.slides['0'].elements).toHaveLength(1);
  });
});
