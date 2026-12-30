import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseDeck } from '@/core/markdown/parseDeck';
import { importDocx } from './importDocx';

async function sampleDocx(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0"?><w:document xmlns:w="w" xmlns:r="r" xmlns:a="a">
      <w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>产品方案</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>背景与目标</w:t></w:r></w:p>
        <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>核心需求</w:t></w:r><w:r><w:t>：轻量离线</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
          <w:r><w:t>第一步</w:t></w:r></w:p>
        <w:p><w:r><w:drawing><a:blip r:embed="rIdImg"/></a:blip></w:drawing></w:r></w:p>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>指标</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>目标</w:t></w:r></w:p></w:tc></w:tr>
          <w:tr><w:tc><w:p><w:r><w:t>体积</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>13MB</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
        <w:p><w:hyperlink r:id="rIdLink"><w:r><w:t>参考链接</w:t></w:r></w:hyperlink></w:p>
        <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>实施计划</w:t></w:r></w:p>
        <w:p><w:r><w:t>第二阶段</w:t></w:r></w:p>
      </w:body>
    </w:document>`,
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<Relationships xmlns="rels">
      <Relationship Id="rIdImg" Type="image" Target="media/pic.png"/>
      <Relationship Id="rIdLink" Type="hyperlink" Target="https://example.com" TargetMode="External"/>
    </Relationships>`,
  );
  zip.file(
    'word/styles.xml',
    `<w:styles xmlns:w="w">
      <w:style w:type="paragraph" w:styleId="Heading1"><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
      <w:style w:type="paragraph" w:styleId="Heading2"><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
    </w:styles>`,
  );
  zip.file(
    'word/numbering.xml',
    `<w:numbering xmlns:w="w">
      <w:abstractNum w:abstractNumId="0"><w:numFmt w:val="decimal"/></w:abstractNum>
      <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
    </w:numbering>`,
  );
  zip.file('word/media/pic.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  return zip.generateAsync({ type: 'uint8array' });
}

describe('importDocx', () => {
  it('按二级标题分页，并保留加粗、列表、表格、图片与超链接', async () => {
    const result = await importDocx(await sampleDocx(), {
      title: '方案',
      assetsDirName: 'plan_assets',
    });
    const deck = parseDeck(result.markdown);
    expect(deck.meta.title).toBe('方案');
    expect(result.slideCount).toBe(2);
    expect(deck.slides).toHaveLength(2);
    expect(result.markdown).toContain('# 产品方案');
    expect(result.markdown).toContain('## 背景与目标');
    expect(result.markdown).toContain('**核心需求**：轻量离线');
    expect(result.markdown).toContain('1. 第一步');
    expect(result.markdown).toContain('| 指标 | 目标 |');
    expect(result.markdown).toContain('[参考链接](https://example.com)');
    expect(result.markdown).toContain('![](plan_assets/image-1.png)');
    expect(result.assets).toHaveLength(1);
    expect(result.layout).toBeNull();
    expect(result.markdown.split('\n\n---\n\n')).toHaveLength(2);
  });

  it('文档没有标题样式时按篇幅自动分页并提示', async () => {
    const zip = new JSZip();
    const paragraphs = Array.from({ length: 12 }, (_, index) =>
      `<w:p><w:r><w:t>第 ${index + 1} 段内容用于测试自动分页的篇幅阈值是否生效。</w:t></w:r></w:p>`,
    ).join('');
    zip.file('word/document.xml', `<w:document xmlns:w="w"><w:body>${paragraphs}</w:body></w:document>`);
    const result = await importDocx(await zip.generateAsync({ type: 'uint8array' }));
    expect(result.slideCount).toBeGreaterThan(1);
    expect(result.warnings.join('；')).toContain('自动分页');
  });
});
