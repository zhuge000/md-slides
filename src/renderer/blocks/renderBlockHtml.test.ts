import { describe, expect, it } from 'vitest';
import { renderBlockToHtml } from './renderBlockHtml';

describe('renderBlockToHtml', () => {
  it('渲染 GFM 表格', () => {
    const html = renderBlockToHtml('| A | B |\n| - | - |\n| 1 | 2 |');
    expect(html).toContain('<table>');
    expect(html).toContain('<td>1</td>');
  });

  it('渲染数学公式为 KaTeX', () => {
    const html = renderBlockToHtml('$$\na^2 + b^2 = c^2\n$$');
    expect(html).toContain('katex');
  });

  it('渲染代码块高亮', () => {
    const html = renderBlockToHtml('```ts\nconst a = 1;\n```');
    expect(html).toContain('hljs');
    expect(html).toContain('const');
  });

  it('渲染任务列表与删除线', () => {
    const html = renderBlockToHtml('- [x] 完成\n- ~~废弃~~');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('<del>废弃</del>');
  });

  it('按需重写图片相对路径', () => {
    const source = '![图](assets/pic.png)\n\n<img src="assets/raw.png" alt="raw" />';
    const plain = renderBlockToHtml(source);
    expect(plain).toContain('src="assets/pic.png"');

    const resolved = renderBlockToHtml(source, {
      resolveImageSrc: (src) => `asset://localhost/${src}`,
    });
    expect(resolved).toContain('src="asset://localhost/assets/pic.png"');
    expect(resolved).toContain('src="asset://localhost/assets/raw.png"');
  });

  it('把百分号编码的中文路径还原后再交给地址解析器', () => {
    const dir = 'a_朱戈_培训_assets';
    const seen: string[] = [];
    const html = renderBlockToHtml(
      `![封面](<a_朱戈_培训_assets/封面 1.png>)\n\n<video src="${dir}/演示.mp4" poster="${dir}/首帧.png"></video>`,
      {
        resolveImageSrc: (src) => {
          seen.push(src);
          return `asset://localhost/${src}`;
        },
      },
    );
    expect(seen).toEqual([
      `${dir}/封面 1.png`,
      `${dir}/演示.mp4`,
      `${dir}/首帧.png`,
    ]);
    expect(html).not.toContain('%E6%9C%B1');
    expect(html).toContain(`src="asset://localhost/${dir}/封面 1.png"`);
  });

  it('重写原始 HTML 视频与 source 的相对地址', () => {
    const source =
      '<video src="assets/clip.mp4" poster="assets/poster.png" controls></video>\n\n' +
      '<video controls><source src="assets/clip.webm" type="video/webm" /></video>';
    const plain = renderBlockToHtml(source);
    expect(plain).toContain('src="assets/clip.mp4"');

    const resolved = renderBlockToHtml(source, {
      resolveImageSrc: (src) => `asset://localhost/${src}`,
    });
    expect(resolved).toContain('src="asset://localhost/assets/clip.mp4"');
    expect(resolved).toContain('poster="asset://localhost/assets/poster.png"');
    expect(resolved).toContain('src="asset://localhost/assets/clip.webm"');
  });

  it('视频保持原生可播放标签，缺少 controls 时补齐且不自动生成 poster', () => {
    const html = renderBlockToHtml('<video src="assets/clip.mp4"></video>', {
      resolveImageSrc: (src) => `asset://localhost/${src}`,
    });
    expect(html).toContain('controls');
    expect(html).not.toContain('poster=');
  });

  it('保留工具栏生成的行内 HTML 样式与下划线', () => {
    const html = renderBlockToHtml(
      '普通 **加粗** <u>下划线</u> <span style="color: #e8463a; font-size: 36px">彩色大字</span>',
    );
    expect(html).toContain('<strong>加粗</strong>');
    expect(html).toContain('<u>下划线</u>');
    expect(html).toContain('color: #e8463a');
    expect(html).toContain('font-size: 36px');
  });

  it('支持 Python 代码块语法高亮', () => {
    const html = renderBlockToHtml('```python\ndef greet(name):\n    print("hi", name)\n```');
    expect(html).toContain('language-python');
    expect(html).toContain('hljs-keyword');
    expect(html).toContain('hljs-title function_');
  });

  it('隐藏指定序号的图片并保留相邻文字', () => {
    const source = '文字 ![图](assets/a.png)\n\n![图二](assets/b.png)';
    const html = renderBlockToHtml('文字 ![图](assets/a.png)', {
      hiddenImageOrdinals: [0],
    });
    expect(html).toContain('md-image-hidden');
    expect(html).toContain('文字');

    const untouched = renderBlockToHtml(source, { hiddenImageOrdinals: [] });
    expect(untouched).not.toContain('md-image-hidden');
  });
});
