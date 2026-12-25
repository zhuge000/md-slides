import { describe, expect, it } from 'vitest';
import { computeOverflowFit, MIN_OVERFLOW_SCALE, NO_OVERFLOW_FIT } from './overflow';

describe('overflow', () => {
  it('内容未超出页面时不缩放', () => {
    expect(computeOverflowFit(1280, 720, 1280, 720)).toEqual(NO_OVERFLOW_FIT);
    expect(computeOverflowFit(1280, 720, 1200, 700).scale).toBe(1);
  });

  it('内容超出时按比例有限度缩小', () => {
    const fit = computeOverflowFit(1280, 720, 1280, 900);
    expect(fit.overflowing).toBe(true);
    expect(fit.clipped).toBe(false);
    expect(fit.scale).toBe(0.8);
    expect(fit.percent).toBe(80);

    const mild = computeOverflowFit(1280, 720, 1280, 800);
    expect(mild.scale).toBe(0.9);
    expect(mild.percent).toBe(90);
    expect(mild.clipped).toBe(false);
  });

  it('缩到最小比例仍放不下时标记 clipped', () => {
    const fit = computeOverflowFit(1280, 720, 1280, 1200);
    expect(fit.rawScale).toBeCloseTo(0.6, 5);
    expect(fit.scale).toBe(MIN_OVERFLOW_SCALE);
    expect(fit.clipped).toBe(true);
    expect(fit.percent).toBe(80);
  });

  it('水平与垂直同时溢出时取更小的缩放比例', () => {
    const fit = computeOverflowFit(1000, 500, 2000, 520, 0.5);
    expect(fit.rawScale).toBeCloseTo(0.5, 5);
    expect(fit.scale).toBe(0.5);
    expect(fit.clipped).toBe(false);
  });

  it('边界值：恰好缩到下限时不算 clipped', () => {
    const fit = computeOverflowFit(1280, 720, 1280, 900, 0.8);
    expect(fit.scale).toBe(0.8);
    expect(fit.clipped).toBe(false);
  });
});
