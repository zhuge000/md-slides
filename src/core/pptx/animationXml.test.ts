import { describe, expect, it } from 'vitest';
import { buildAnimationTimingXml, mapEffectForPptx } from './animationXml';

describe('PPTX animation xml', () => {
  it('不支持的动效降级为 fade', () => {
    expect(mapEffectForPptx('flyIn')).toBe('fade');
    expect(mapEffectForPptx('zoom')).toBe('fade');
    expect(mapEffectForPptx('wipe')).toBe('wipe');
  });

  it('生成包含点击分组与目标 shape id 的 timing XML', () => {
    const xml = buildAnimationTimingXml([
      { shapeId: '3', anim: { in: { effect: 'fade', trigger: 'click', durationMs: 500 } } },
      {
        shapeId: '4',
        anim: {
          in: { effect: 'wipe', direction: 'left', trigger: 'click', durationMs: 600 },
          out: { effect: 'fade', trigger: 'click', durationMs: 400 },
        },
      },
    ]);
    expect(xml).toContain('<p:timing>');
    expect(xml).toContain('nodeType="clickEffect"');
    expect(xml).toContain('filter="fade"');
    expect(xml).toContain('filter="wipe(left)"');
    expect(xml).toContain('spid="3"');
    expect(xml).toContain('spid="4"');
    expect(xml).toContain('val="hidden"');
  });

  it('没有动效时返回 null', () => {
    expect(buildAnimationTimingXml([{ shapeId: '3', anim: {} }])).toBeNull();
  });
});
