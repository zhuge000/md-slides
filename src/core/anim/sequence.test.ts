import { describe, expect, it } from 'vitest';
import type { SlidePatch } from '@/core/model/types';
import { buildAnimationSteps, computeAnimationVisuals } from './sequence';

const slide = { blocks: [{ id: 'b1' }, { id: 'b2' }] };
const effect = (trigger: 'click' | 'after' | 'with') => ({
  effect: 'fade' as const,
  trigger,
  durationMs: 500,
});
const element = {
  id: 'e1',
  type: 'text' as const,
  x: 0,
  y: 0,
  w: 100,
  h: 40,
  text: 'x',
  z: 1,
};
const element2 = { ...element, id: 'e2', z: 2 };

describe('animation sequence', () => {
  it('按点击分组并保留块/元素顺序', () => {
    const patch: SlidePatch = {
      mode: 'frozen',
      blockAnims: { b1: { in: { ...effect('click'), effect: 'wipe' } } },
      elements: [
        { ...element, anim: { in: effect('with') } },
        { ...element2, anim: { in: effect('click'), out: effect('click') } },
      ],
    };
    const steps = buildAnimationSteps(slide, patch);
    expect(steps).toHaveLength(3);
    expect(steps[0].effects.map((item) => item.targetId)).toEqual([
      'block:b1',
      'element:e1',
    ]);
    expect(steps[1].effects[0]).toMatchObject({ targetId: 'element:e2', phase: 'in' });
    expect(steps[2].effects[0]).toMatchObject({ targetId: 'element:e2', phase: 'out' });
  });

  it('触发前隐藏入场目标，退场后隐藏目标', () => {
    const patch: SlidePatch = {
      mode: 'frozen',
      elements: [{ ...element, anim: { in: effect('click'), out: effect('click') } }],
    };
    const steps = buildAnimationSteps(slide, patch);
    expect(computeAnimationVisuals(steps, -1)['element:e1'].hidden).toBe(true);
    expect(computeAnimationVisuals(steps, 0)['element:e1'].hidden).toBe(false);
    expect(computeAnimationVisuals(steps, 0)['element:e1'].active?.phase).toBe('in');
    expect(computeAnimationVisuals(steps, 1)['element:e1'].hidden).toBe(false);
    expect(computeAnimationVisuals(steps, 1)['element:e1'].active?.phase).toBe('out');
    expect(computeAnimationVisuals(steps, 2)['element:e1'].hidden).toBe(true);
  });

  it('按 animOrder 调整动画先后顺序', () => {
    const patch: SlidePatch = {
      mode: 'frozen',
      elements: [
        { ...element, anim: { in: effect('click') } },
        { ...element2, anim: { in: effect('click') } },
      ],
      animOrder: ['element:e2', 'element:e1'],
    };
    const steps = buildAnimationSteps(slide, patch);
    expect(steps.map((item) => item.effects[0].targetId)).toEqual([
      'element:e2',
      'element:e1',
    ]);
  });

  it('after 触发的动画延迟到前一个动画结束之后', () => {
    const patch: SlidePatch = {
      mode: 'frozen',
      elements: [
        { ...element, anim: { in: effect('click') } },
        { ...element2, anim: { in: effect('after') } },
      ],
    };
    const steps = buildAnimationSteps(slide, patch);
    expect(steps).toHaveLength(1);
    expect(steps[0].effects[1].effect.delayMs).toBe(500);
  });
});
