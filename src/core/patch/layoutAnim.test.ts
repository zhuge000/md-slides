import { describe, expect, it } from 'vitest';
import { parseLayout } from './layout';

describe('layout blockAnims', () => {
  it('接受合法 blockAnims 并保留', () => {
    const raw = JSON.stringify({
      version: 1,
      slideSize: { w: 1280, h: 720 },
      slides: {
        '0': {
          mode: 'frozen',
          blockAnims: {
            b1: { in: { effect: 'fade', trigger: 'click', durationMs: 500 } },
          },
        },
      },
    });
    const result = parseLayout(raw);
    expect(result.status).toBe('ok');
    expect(result.patch.slides['0']?.blockAnims?.b1.in?.effect).toBe('fade');
  });

  it('校验 animOrder 必须为字符串数组', () => {
    const ok = parseLayout(
      JSON.stringify({
        version: 1,
        slideSize: { w: 1280, h: 720 },
        slides: { '0': { mode: 'frozen', animOrder: ['element:e1', 'block:b1'] } },
      }),
    );
    expect(ok.status).toBe('ok');
    expect(ok.patch.slides['0']?.animOrder).toEqual(['element:e1', 'block:b1']);
    const bad = parseLayout(
      JSON.stringify({
        version: 1,
        slideSize: { w: 1280, h: 720 },
        slides: { '0': { mode: 'frozen', animOrder: [123] } },
      }),
    );
    expect(bad.status).toBe('invalid');
  });

  it('拒绝非法 blockAnims 动效并回退为空布局', () => {
    const raw = JSON.stringify({
      version: 1,
      slideSize: { w: 1280, h: 720 },
      slides: {
        '0': {
          mode: 'frozen',
          blockAnims: { b1: { in: { effect: 'bounce', trigger: 'click', durationMs: 0 } } },
        },
      },
    });
    const result = parseLayout(raw);
    expect(result.status).toBe('invalid');
  });
});
