/**
 * 幻灯片动效序列：将块/元素上的 AnimSpec 展开为按点击推进的步骤序列。
 * 纯逻辑，供放映器、演示者窗口与 PPTX 动画导出共用。
 */
import type { AnimEffect, AnimSpec, SlidePatch } from '@/core/model/types';

export interface AnimationSlideLike {
  blocks: Array<{ id: string }>;
}

export type AnimationTargetKind = 'block' | 'element';

export interface AnimationEffectEntry {
  /** 目标 ID：block:<blockId> 或 element:<elementId> */
  targetId: string;
  kind: AnimationTargetKind;
  phase: 'in' | 'out';
  effect: AnimEffect;
}

export interface AnimationStep {
  effects: AnimationEffectEntry[];
}

export interface AnimationTargetVisual {
  hidden: boolean;
  active?: AnimationEffectEntry;
}

export function blockAnimTargetId(blockId: string): string {
  return `block:${blockId}`;
}

export function elementAnimTargetId(elementId: string): string {
  return `element:${elementId}`;
}

export interface AnimationTargetInfo {
  targetId: string;
  kind: AnimationTargetKind;
  anim: AnimSpec;
  blockId?: string;
  elementId?: string;
}

/**
 * 收集当前页的动画目标并按 animOrder 排序；未在 animOrder 中的目标按
 * “内容块顺序 + 元素 z 顺序”追加到末尾。
 */
export function listAnimationTargets(
  slide: AnimationSlideLike,
  patch?: SlidePatch,
): AnimationTargetInfo[] {
  const hidden = new Set(patch?.hiddenBlocks ?? []);
  const natural: AnimationTargetInfo[] = [];

  for (const block of slide.blocks) {
    if (hidden.has(block.id)) continue;
    const anim = patch?.blockAnims?.[block.id] ?? patch?.boxes?.[block.id]?.anim;
    if (!anim || (!anim.in && !anim.out)) continue;
    natural.push({
      targetId: blockAnimTargetId(block.id),
      kind: 'block',
      anim,
      blockId: block.id,
    });
  }

  const elements = [...(patch?.elements ?? [])].sort((a, b) => a.z - b.z);
  for (const element of elements) {
    const anim = element.anim;
    if (!anim || (!anim.in && !anim.out)) continue;
    natural.push({
      targetId: elementAnimTargetId(element.id),
      kind: 'element',
      anim,
      elementId: element.id,
    });
  }

  const order = patch?.animOrder ?? [];
  if (order.length === 0) return natural;
  const byId = new Map(natural.map((item) => [item.targetId, item]));
  const ordered: AnimationTargetInfo[] = [];
  for (const targetId of order) {
    const item = byId.get(targetId);
    if (!item) continue;
    ordered.push(item);
    byId.delete(targetId);
  }
  for (const item of natural) {
    if (byId.has(item.targetId)) ordered.push(item);
  }
  return ordered;
}

/** 按 animOrder（缺省为内容块顺序 + 元素 z 顺序）构建点击步进序列 */
export function buildAnimationSteps(
  slide: AnimationSlideLike,
  patch?: SlidePatch,
): AnimationStep[] {
  const steps: AnimationStep[] = [];

  const append = (entry: AnimationEffectEntry) => {
    const trigger = entry.effect.trigger;
    if (trigger === 'click' || steps.length === 0) {
      steps.push({ effects: [entry] });
      return;
    }
    const last = steps[steps.length - 1];
    let delayMs = entry.effect.delayMs ?? 0;
    if (trigger === 'after') {
      const previousEnd = Math.max(
        ...last.effects.map((item) => (item.effect.delayMs ?? 0) + item.effect.durationMs),
        0,
      );
      delayMs += previousEnd;
    }
    last.effects.push({ ...entry, effect: { ...entry.effect, delayMs } });
  };

  for (const target of listAnimationTargets(slide, patch)) {
    if (target.anim.in) {
      append({ targetId: target.targetId, kind: target.kind, phase: 'in', effect: target.anim.in });
    }
    if (target.anim.out) {
      append({
        targetId: target.targetId,
        kind: target.kind,
        phase: 'out',
        effect: target.anim.out,
      });
    }
  }

  return steps;
}

/**
 * 计算某一动画步骤下每个目标的可见性与当前步骤正在执行的动效。
 * step = -1 表示已进入页面但尚未触发第一个点击动画。
 */
export function computeAnimationVisuals(
  steps: AnimationStep[],
  step: number,
): Record<string, AnimationTargetVisual> {
  const visuals: Record<string, AnimationTargetVisual> = {};
  const inInfo = new Map<string, { index: number; entry: AnimationEffectEntry }>();
  const outInfo = new Map<string, { index: number; entry: AnimationEffectEntry }>();

  steps.forEach((animationStep, index) => {
    for (const entry of animationStep.effects) {
      if (entry.phase === 'in') {
        if (!inInfo.has(entry.targetId)) inInfo.set(entry.targetId, { index, entry });
      } else if (!outInfo.has(entry.targetId)) {
        outInfo.set(entry.targetId, { index, entry });
      }
    }
  });

  const targetIds = new Set<string>([...inInfo.keys(), ...outInfo.keys()]);
  for (const targetId of targetIds) {
    const inState = inInfo.get(targetId);
    const outState = outInfo.get(targetId);
    const active = steps[step]?.effects.find((entry) => entry.targetId === targetId);
    let hidden = false;
    if (inState && step < inState.index) hidden = true;
    if (outState && step > outState.index) hidden = true;
    visuals[targetId] = { hidden, active };
  }
  return visuals;
}

/** 收集页面中包含的动画目标，用于在编辑器中展示/清理 */
export function collectAnimSpecs(
  slide: AnimationSlideLike,
  patch?: SlidePatch,
): Array<{ targetId: string; anim: AnimSpec }> {
  return listAnimationTargets(slide, patch).map((target) => ({
    targetId: target.targetId,
    anim: target.anim,
  }));
}
