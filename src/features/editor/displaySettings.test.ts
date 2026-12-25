import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISPLAY_SETTINGS,
  SLIDE_BASE_FONT_SIZE,
  SLIDE_BASE_LINE_HEIGHT,
  slideFontScale,
  slideLineScale,
} from './displaySettings';

describe('编辑器字号/行距到幻灯片预览的换算', () => {
  it('默认值对应倍率 1，幻灯片基准字号与行距不变', () => {
    expect(slideFontScale(DEFAULT_DISPLAY_SETTINGS.fontSize)).toBe(1);
    expect(slideLineScale(DEFAULT_DISPLAY_SETTINGS.lineHeight)).toBe(1);
  });

  it('按编辑器设置的比例等比缩放幻灯片字号与行距', () => {
    expect(SLIDE_BASE_FONT_SIZE * slideFontScale(21)).toBe(45);
    expect(SLIDE_BASE_LINE_HEIGHT * slideLineScale(2.9)).toBeCloseTo(3.1, 5);
  });
});
