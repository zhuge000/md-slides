import { describe, expect, it } from 'vitest';
import { en, ja, zh, type MessageKey } from './messages';
import { LOCALE_OPTIONS, resolveLocale, translate } from './index';

describe('i18n', () => {
  it('中英日键集合完全一致且没有空文案', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
    expect(Object.keys(ja).sort()).toEqual(Object.keys(zh).sort());
    for (const value of [...Object.values(zh), ...Object.values(en), ...Object.values(ja)]) {
      expect(value.trim().length).toBeGreaterThan(0);
    }
  });

  it('占位符在三语中完全一致', () => {
    const placeholderRe = /\{\w+\}/g;
    for (const key of Object.keys(zh) as MessageKey[]) {
      const expected = (zh[key].match(placeholderRe) ?? []).sort().join(',');
      expect((en[key].match(placeholderRe) ?? []).sort().join(',')).toBe(expected);
      expect((ja[key].match(placeholderRe) ?? []).sort().join(',')).toBe(expected);
    }
  });

  it('支持占位符替换', () => {
    expect(translate('zh', 'export.done', { count: 3, path: '/tmp/a.pptx' })).toContain('3');
    expect(translate('en', 'presenter.pageInfo', { index: 2, total: 5 })).toBe(
      'Slide 2 / 5',
    );
    expect(translate('ja', 'presenter.pageInfo', { index: 2, total: 5 })).toBe(
      '2 / 5 ページ',
    );
  });

  it('中英日字典返回对应语言', () => {
    expect(translate('zh', 'app.play')).toBe('放映');
    expect(translate('en', 'app.play')).toBe('Present');
    expect(translate('ja', 'app.play')).toBe('スライドショー');
    expect(LOCALE_OPTIONS.map((option) => option.locale)).toEqual(['zh', 'en', 'ja']);
  });

  it('语言优先级：启动参数 > 手动选择 > 系统语言 > 中文兜底', () => {
    expect(resolveLocale('en', 'zh', ['ja-JP'])).toBe('en');
    expect(resolveLocale('zh-CN', 'ja', ['en-US'])).toBe('zh');
    expect(resolveLocale(null, 'ja', ['en-US', 'zh-CN'])).toBe('ja');
    expect(resolveLocale(null, null, ['en-US', 'zh-CN'])).toBe('en');
    expect(resolveLocale(null, null, ['ja-JP'])).toBe('ja');
    expect(resolveLocale(null, null, ['fr-FR'])).toBe('zh');
    expect(resolveLocale(null, null, [])).toBe('zh');
  });
});
