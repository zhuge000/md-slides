import { describe, expect, it } from 'vitest';
import {
  analyzeAssets,
  collectImageReferences,
  replaceImageReference,
} from './references';
import type { LayoutPatch } from '@/core/model/types';

const MARKDOWN = `# 页

![图](demo_assets/a.png)

![缺失](demo_assets/missing.png)

![外链](https://example.com/x.png)
`;

describe('asset references', () => {
  it('收集 Markdown 图片与布局自由图片引用，忽略外链', () => {
    const layout: LayoutPatch = {
      version: 1,
      slideSize: { w: 1280, h: 720 },
      slides: {
        '0': {
          mode: 'frozen',
          elements: [
            {
              id: 'el_1',
              type: 'image',
              z: 1,
              x: 0,
              y: 0,
              w: 10,
              h: 10,
              src: 'demo_assets/b.png',
            },
          ],
        },
      },
    };
    expect(collectImageReferences(MARKDOWN, layout)).toEqual([
      'demo_assets/a.png',
      'demo_assets/b.png',
      'demo_assets/missing.png',
    ]);
  });

  it('同时收集原始 HTML 视频的 src 引用', () => {
    const md = '# 页\n\n<video src="demo_assets/clip.mp4" controls></video>\n';
    const refs = collectImageReferences(md);
    expect(refs).toContain('demo_assets/clip.mp4');
    expect(analyzeAssets('demo_assets', [], refs).missing).toContain('demo_assets/clip.mp4');
  });

  it('中文路径以 URI 编码形式引用时仍与磁盘文件一致', () => {
    const refs = collectImageReferences(
      '# 页\n\n![封面](<a_朱戈_培训_assets/%E5%B0%81%E9%9D%A2.png>)\n',
    );
    expect(refs).toEqual(['a_朱戈_培训_assets/封面.png']);
    const result = analyzeAssets('a_朱戈_培训_assets', ['a_朱戈_培训_assets/封面.png'], refs);
    expect(result.unused).toEqual([]);
    expect(result.missing).toEqual([]);
  });

  it('识别未引用文件与缺失引用', () => {
    const result = analyzeAssets(
      'demo_assets',
      ['demo_assets/a.png', 'demo_assets/unused.png'],
      ['demo_assets/a.png', 'demo_assets/missing.png', 'other/x.png'],
    );
    expect(result.unused).toEqual(['demo_assets/unused.png']);
    expect(result.missing).toEqual(['demo_assets/missing.png']);
  });

  it('替换 Markdown 中的图片路径', () => {
    expect(replaceImageReference(MARKDOWN, 'demo_assets/missing.png', 'demo_assets/new.png')).toContain(
      '![缺失](demo_assets/new.png)',
    );
  });
});
