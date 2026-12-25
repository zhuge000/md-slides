import { describe, expect, it } from 'vitest';
import { isExternalUrl, joinProjectPath } from './paths';

describe('paths', () => {
  it('拼接 POSIX 项目路径并清理 ./ 前缀', () => {
    expect(joinProjectPath('/Users/demo/deck', './assets/pic.png')).toBe(
      '/Users/demo/deck/assets/pic.png',
    );
    expect(joinProjectPath('/Users/demo/deck/', 'assets\\pic.png')).toBe(
      '/Users/demo/deck/assets/pic.png',
    );
  });

  it('适配 Windows 目录分隔符', () => {
    expect(joinProjectPath('C:\\Users\\demo\\deck', 'assets/pic.png')).toBe(
      'C:\\Users\\demo\\deck\\assets\\pic.png',
    );
  });

  it('识别外部地址', () => {
    expect(isExternalUrl('https://example.com/a.png')).toBe(true);
    expect(isExternalUrl('data:image/png;base64,xxx')).toBe(true);
    expect(isExternalUrl('asset://localhost/a')).toBe(true);
    expect(isExternalUrl('assets/pic.png')).toBe(false);
    expect(isExternalUrl('./assets/pic.png')).toBe(false);
  });
});
