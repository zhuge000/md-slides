import { describe, expect, it } from 'vitest';
import { decodeAssetUriPath, isExternalUrl, joinProjectPath } from './paths';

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

  it('把 URI 百分号编码还原成磁盘路径', () => {
    expect(decodeAssetUriPath('a_%E6%9C%B1%E6%88%88_%E5%9F%B9%E8%AE%AD_assets/%E5%B0%81%E9%9D%A2%201.png'))
      .toBe('a_朱戈_培训_assets/封面 1.png');
    expect(decodeAssetUriPath('assets/pic.png')).toBe('assets/pic.png');
    expect(decodeAssetUriPath('assets/中文.png')).toBe('assets/中文.png');
    expect(decodeAssetUriPath('  assets/%E4%B8%AD.png  ')).toBe('assets/中.png');
    expect(decodeAssetUriPath('assets/%E4%B8%AD%ZZ.png')).toBe('assets/%E4%B8%AD%ZZ.png');
    expect(decodeAssetUriPath('assets/100%.png')).toBe('assets/100%.png');
  });
});
