import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectLocalImageRefs,
  normalizeProjectDir,
  projectAssetRelativePath,
  resolveProjectAssetSrc,
} from './assets';

afterEach(() => vi.unstubAllGlobals());

describe('项目资源路径', () => {
  it('去掉 Windows canonicalize 的 \\\\?\\ 前缀', () => {
    expect(normalizeProjectDir('\\\\?\\C:\\Work\\Moldflow_API_training')).toBe(
      'C:\\Work\\Moldflow_API_training',
    );
    expect(normalizeProjectDir('/home/user/deck')).toBe('/home/user/deck');
  });

  it('从 asset 协议地址还原项目内相对路径', () => {
    const dir = 'C:\\Work\\Moldflow_API_training';
    const relative = 'a_朱戈_培训_assets/image-1.jpg';
    const encoded = encodeURIComponent(`${dir}\\${relative}`);
    expect(projectAssetRelativePath(dir, `http://asset.localhost/${encoded}`)).toBe(relative);
    expect(projectAssetRelativePath(dir, 'https://example.com/a.png')).toBeNull();
  });

  it('收集 Markdown 中的本地图片引用并忽略外链与视频', () => {
    const markdown = [
      '![](deck_assets/image-1.jpg)',
      '![标题](<deck_assets/my image.png>)',
      '<img src="deck_assets/pic.svg" />',
      '<video src="deck_assets/clip.mp4"></video>',
      '![](https://example.com/remote.png)',
      '![](deck_assets/image-1.jpg)',
    ].join('\n');
    expect(collectLocalImageRefs(markdown)).toEqual([
      'deck_assets/image-1.jpg',
      'deck_assets/my image.png',
      'deck_assets/pic.svg',
    ]);
  });

  it('收集 Markdown 中百分号编码的中文图片路径并还原为磁盘路径', () => {
    const dir = 'C:\\Work\\培训 资料';
    const relative = 'a_朱戈_培训_assets/封面 1.png';
    expect(
      collectLocalImageRefs(
        '![封面](<a_%E6%9C%B1%E6%88%88_%E5%9F%B9%E8%AE%AD_assets/%E5%B0%81%E9%9D%A2%201.png>)',
      ),
    ).toEqual([relative]);
    expect(
      projectAssetRelativePath(
        dir,
        `http://asset.localhost/${encodeURIComponent(`${dir}\\${relative}`)}`,
      ),
    ).toBe(relative);
  });

  it('中文项目路径只编码一次，不产生 %25 双重编码', () => {
    const dir = 'C:\\Work\\培训 资料';
    const relative = 'a_朱戈_培训_assets/封面 1.png';
    vi.stubGlobal('window', {
      __TAURI_INTERNALS__: {
        convertFileSrc: (path: string) => `http://asset.localhost/${encodeURIComponent(path)}`,
      },
    });
    const uriPath = encodeURIComponent(relative).replace(/%2F/g, '/');
    const url = resolveProjectAssetSrc(dir, uriPath);
    const absolute = `${dir}\\${relative.replace(/\//g, '\\')}`;
    expect(url).toBe(`http://asset.localhost/${encodeURIComponent(absolute)}`);
    expect(url).not.toContain('%25');
  });
});
