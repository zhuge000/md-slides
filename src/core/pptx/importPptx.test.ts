import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseDeck } from '@/core/markdown/parseDeck';
import { importPptx } from './importPptx';

async function samplePptx(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0"?><p:presentation xmlns:p="p" xmlns:r="r">
      <p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>
      <p:sldSz cx="12192000" cy="6858000"/>
    </p:presentation>`,
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0"?><Relationships xmlns="rels">
      <Relationship Id="rId2" Type="slide" Target="slides/slide1.xml"/>
    </Relationships>`,
  );
  zip.file(
    'ppt/slides/slide1.xml',
    `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="6096000" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>
        <p:txBody><a:bodyPr/><a:p><a:r><a:t>Hello PPTX</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="800000" y="2000000"/><a:ext cx="2000000" cy="1000000"/></a:xfrm><a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr>
        <p:txBody><a:bodyPr/><a:p/></p:txBody>
      </p:sp>
      <p:graphicFrame>
        <p:xfrm><a:off x="1000000" y="3000000"/><a:ext cx="4000000" cy="1200000"/></p:xfrm>
        <a:graphic><a:graphicData><a:tbl>
          <a:tblGrid><a:gridCol w="2000000"/><a:gridCol w="2000000"/></a:tblGrid>
          <a:tr h="600000"><a:tc><a:txBody><a:p><a:r><a:t>列一</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>列二</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
          <a:tr h="600000"><a:tc><a:txBody><a:p><a:r><a:t>A</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>B</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
        </a:tbl></a:graphicData></a:graphic>
      </p:graphicFrame>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="4" name="Pic"/><p:cNvPicPr/></p:nvPicPr>
        <p:spPr><a:xfrm><a:off x="5000000" y="1000000"/><a:ext cx="2000000" cy="1500000"/></a:xfrm></p:spPr>
        <p:blipFill><a:blip r:embed="rIdImg1"/></p:blipFill>
      </p:pic>
    </p:spTree></p:cSld></p:sld>`,
  );
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<?xml version="1.0"?><Relationships xmlns="rels">
      <Relationship Id="rIdImg1" Type="image" Target="../media/image1.png"/>
    </Relationships>`,
  );
  zip.file('ppt/media/image1.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  return zip.generateAsync({ type: 'uint8array' });
}

describe('importPptx', () => {
  it('把文本、表格、图片、形状转换为 Markdown + layout', async () => {
    const result = await importPptx(await samplePptx(), {
      title: 'Demo',
      assetsDirName: 'demo_assets',
    });
    expect(result.slideCount).toBe(1);
    expect(result.markdown).toContain('# Hello PPTX');
    expect(result.markdown).toContain('| 列一 | 列二 |');
    expect(result.markdown).toContain('![](demo_assets/image-1.png)');
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0].name).toBe('image-1.png');
    expect(result.slideSize).toEqual({ w: 1280, h: 720 });

    const deck = parseDeck(result.markdown);
    expect(deck.slides).toHaveLength(1);
    expect(deck.slides[0].blocks.length).toBeGreaterThanOrEqual(3);
    const patch = result.layout.slides['0'];
    expect(patch?.mode).toBe('frozen');
    expect(Object.keys(patch?.boxes ?? {}).length).toBeGreaterThanOrEqual(3);
    expect(patch?.elements?.some((element) => element.type === 'shape')).toBe(true);
  });
});
