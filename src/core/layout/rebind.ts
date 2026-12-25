/**
 * 块重绑定：md 内容改动后块 ID 会变化，
 * 按页序号 + 块类型 + 位置把旧覆盖坐标迁移到新块上。
 *
 * 图片来源绑定（hiddenBlocks / image 元素的 sourceBlockId）与几何坐标不同：
 * 它们代表「某个 Markdown 图片块已被提升为自由元素」，只能按图片 src 精确匹配，
 * 不能按位置迁移到相邻的其它图片块，否则删掉一张图会误隐藏下一张图并让旧图残留。
 * 源图确实消失时回收该派生元素，避免预览中出现 MD 里已删除的内容。
 */
import { getBlockImages, type ParsedBlock, type ParsedDeck } from '@/core/markdown/parseDeck';
import type { LayoutPatch, SlideElement, SlidePatch } from '@/core/model/types';
import { isFloatableBlock } from './blockBox';

export interface RebindResult {
  layout: LayoutPatch;
  changed: boolean;
}

function blockImageSources(block: ParsedBlock | undefined): string[] {
  if (!block) return [];
  return getBlockImages(block).map((image) => image.src);
}

export function rebindLayout(
  layout: LayoutPatch,
  previousDeck: ParsedDeck,
  nextDeck: ParsedDeck,
): RebindResult {
  if (Object.keys(layout.slides).length === 0) {
    return { layout, changed: false };
  }

  let anyChanged = false;
  const slides: Record<string, SlidePatch> = {};

  for (const [key, patch] of Object.entries(layout.slides)) {
    const boxIds = Object.keys(patch.boxes ?? {});
    const hiddenIds = patch.hiddenBlocks ?? [];
    const sourceIds = (patch.elements ?? [])
      .map((element) => (element.type === 'image' ? element.sourceBlockId : undefined))
      .filter((id): id is string => Boolean(id));
    const sourceRefs = Array.from(new Set([...hiddenIds, ...sourceIds]));
    const referencedIds = Array.from(new Set([...boxIds, ...sourceRefs]));

    if (referencedIds.length === 0) {
      slides[key] = patch;
      continue;
    }

    const slideIndex = Number(key);
    const previousBlocks = previousDeck.slides[slideIndex]?.blocks ?? [];
    const nextBlocks = nextDeck.slides[slideIndex]?.blocks ?? [];
    const nextIds = new Set(nextBlocks.map((block) => block.id));
    // 刷新时顺带回收旧版「整页冻结」写进 json 的文字块坐标，让这些块恢复流式排版
    const floatableIds = new Set(nextBlocks.filter(isFloatableBlock).map((block) => block.id));
    const used = new Set<string>();
    const idMap = new Map<string, string>();

    // 第一遍：新页面中仍存在的块 ID 优先锁定，不能被其他失配块抢占
    for (const oldId of referencedIds) {
      if (nextIds.has(oldId)) {
        idMap.set(oldId, oldId);
        used.add(oldId);
      }
    }

    // 第二遍：图片来源绑定只按图片 src 精确匹配，避免误绑到相邻图片
    for (const oldId of sourceRefs) {
      if (idMap.has(oldId)) continue;
      const sources = blockImageSources(previousBlocks.find((block) => block.id === oldId));
      if (sources.length === 0) continue;
      const match = nextBlocks.find(
        (candidate) =>
          !used.has(candidate.id) &&
          blockImageSources(candidate).some((src) => sources.includes(src)),
      );
      if (match) {
        idMap.set(oldId, match.id);
        used.add(match.id);
      }
    }

    // 第三遍：几何坐标按同类型 + 最近位置迁移（编辑文字后保留手动排版）
    for (const oldId of boxIds) {
      if (idMap.has(oldId)) continue;
      const oldIndex = previousBlocks.findIndex((block) => block.id === oldId);
      const oldBlock = oldIndex >= 0 ? previousBlocks[oldIndex] : undefined;
      if (!oldBlock) continue;
      // 旧版整页冻结留下的文字块坐标不参与迁移，避免抢占浮动块的匹配位置
      if (!isFloatableBlock(oldBlock)) continue;

      let matchId: string | undefined;
      const sameIndex = nextBlocks[oldIndex];
      if (sameIndex && sameIndex.type === oldBlock.type && !used.has(sameIndex.id)) {
        matchId = sameIndex.id;
      }
      if (!matchId) {
        let bestIndex = -1;
        nextBlocks.forEach((candidate, index) => {
          if (used.has(candidate.id) || candidate.type !== oldBlock.type) return;
          if (bestIndex === -1 || Math.abs(index - oldIndex) < Math.abs(bestIndex - oldIndex)) {
            bestIndex = index;
          }
        });
        if (bestIndex >= 0) matchId = nextBlocks[bestIndex].id;
      }
      if (matchId) {
        idMap.set(oldId, matchId);
        used.add(matchId);
      }
    }

    // 最终有效的块 ID：仍存在的块，或已精确重绑的目标
    const validIds = new Set([...nextIds, ...idMap.values()]);
    let slideChanged = false;
    const nextPatch: SlidePatch = { ...patch };

    if (patch.boxes) {
      const nextBoxes: SlidePatch['boxes'] = {};
      for (const [oldId, box] of Object.entries(patch.boxes)) {
        const mapped = idMap.get(oldId) ?? oldId;
        // 既不在新页、也没能重绑的旧坐标是 json 里「设置了但没更新」的残留，必须清掉，
        // 否则刷新后仍有幽灵坐标，让已删除的块继续按旧坐标渲染。
        if (!validIds.has(mapped) || !floatableIds.has(mapped)) {
          slideChanged = true;
          continue;
        }
        if (mapped !== oldId) slideChanged = true;
        nextBoxes[mapped] = box;
      }
      nextPatch.boxes = nextBoxes;
    }

    if (patch.hiddenBlocks) {
      const kept = Array.from(
        new Set(patch.hiddenBlocks.map((id) => idMap.get(id) ?? id).filter((id) => validIds.has(id))),
      );
      if (kept.length !== patch.hiddenBlocks.length || kept.some((id, index) => id !== patch.hiddenBlocks?.[index])) {
        slideChanged = true;
      }
      if (kept.length > 0) nextPatch.hiddenBlocks = kept;
      else delete nextPatch.hiddenBlocks;
    }

    if (patch.elements) {
      const nextElements: SlideElement[] = [];
      for (const element of patch.elements) {
        if (element.type === 'image' && element.sourceBlockId) {
          const mapped = idMap.get(element.sourceBlockId);
          if (mapped && mapped !== element.sourceBlockId) {
            slideChanged = true;
            nextElements.push({ ...element, sourceBlockId: mapped });
            continue;
          }
          if (!mapped && !validIds.has(element.sourceBlockId)) {
            slideChanged = true;
            continue;
          }
        }
        nextElements.push(element);
      }
      if (nextElements.length !== patch.elements.length) slideChanged = true;
      if (nextElements.length > 0) nextPatch.elements = nextElements;
      else delete nextPatch.elements;
    }

    // 块动效与动画顺序也按同一套重绑结果清理，避免 json 里残留已删除块的动画目标
    if (patch.blockAnims) {
      const nextAnims: NonNullable<SlidePatch['blockAnims']> = {};
      for (const [id, anim] of Object.entries(patch.blockAnims)) {
        const mapped = idMap.get(id) ?? id;
        if (!validIds.has(mapped)) {
          slideChanged = true;
          continue;
        }
        if (mapped !== id) slideChanged = true;
        nextAnims[mapped] = anim;
      }
      if (Object.keys(nextAnims).length > 0) nextPatch.blockAnims = nextAnims;
      else delete nextPatch.blockAnims;
    }
    if (patch.animOrder) {
      const elementIds = new Set((nextPatch.elements ?? []).map((element) => element.id));
      const kept = patch.animOrder.filter((target) => {
        if (target.startsWith('element:')) return elementIds.has(target.slice('element:'.length));
        if (target.startsWith('block:')) {
          const id = target.slice('block:'.length);
          return validIds.has(idMap.get(id) ?? id);
        }
        return true;
      });
      if (kept.length !== patch.animOrder.length) slideChanged = true;
      if (kept.length > 0) nextPatch.animOrder = kept;
      else delete nextPatch.animOrder;
    }

    slides[key] = slideChanged ? nextPatch : patch;
    if (slideChanged) anyChanged = true;
  }

  return anyChanged
    ? { layout: { ...layout, slides }, changed: true }
    : { layout, changed: false };
}
