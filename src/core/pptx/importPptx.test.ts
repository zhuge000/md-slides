import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { getSlideTitle, parseDeck } from '@/core/markdown/parseDeck';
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
    expect(result.markdown).toContain('## Hello PPTX');
    expect(result.markdown.startsWith('---\n')).toBe(true);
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

  it('标题排在正文之前，保留隐藏页标记并转义正文中的分页线', async () => {
    const zip = new JSZip();
    zip.file(
      'ppt/presentation.xml',
      `<?xml version="1.0"?><p:presentation xmlns:p="p" xmlns:r="r">
        <p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst>
        <p:sldSz cx="12192000" cy="6858000"/>
      </p:presentation>`,
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      `<?xml version="1.0"?><Relationships xmlns="rels">
        <Relationship Id="rId2" Type="slide" Target="slides/slide1.xml"/>
        <Relationship Id="rId3" Type="slide" Target="slides/slide2.xml"/>
      </Relationships>`,
    );
    zip.file(
      'ppt/slides/slide1.xml',
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r" show="0"><p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:cNvPr id="2" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="609600" y="3000000"/><a:ext cx="6000000" cy="1000000"/></a:xfrm></p:spPr>
          <p:txBody><a:bodyPr/><a:p><a:r><a:t>正文第一行</a:t></a:r></a:p><a:p><a:r><a:t>---</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:nvSpPr><p:cNvPr id="3" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="6096000" cy="914400"/></a:xfrm></p:spPr>
          <p:txBody><a:bodyPr/><a:p><a:r><a:t>页面标题</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld></p:sld>`,
    );
    zip.file(
      'ppt/slides/slide2.xml',
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:cNvPr id="4" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="6096000" cy="914400"/></a:xfrm></p:spPr>
          <p:txBody><a:bodyPr/><a:p><a:r><a:t>第二页</a:t></a:r></a:p></p:txBody></p:sp>
      </p:spTree></p:cSld></p:sld>`,
    );
    zip.file('ppt/slides/_rels/slide1.xml.rels', `<?xml version="1.0"?><Relationships xmlns="rels"/>`);
    zip.file('ppt/slides/_rels/slide2.xml.rels', `<?xml version="1.0"?><Relationships xmlns="rels"/>`);

    const result = await importPptx(await zip.generateAsync({ type: 'uint8array' }));
    const deck = parseDeck(result.markdown);
    expect(deck.slides).toHaveLength(2);
    expect(deck.meta.hiddenSlides).toEqual([1]);
    expect(deck.slides[0].blocks[0].source).toBe('## 页面标题');
    expect(result.markdown).toContain('\\---');
  });

  it('导入时沿用传入的主题与字体', async () => {
    const result = await importPptx(await samplePptx(), {
      theme: 'dark',
      font: 'serif',
    });
    const deck = parseDeck(result.markdown);
    expect(deck.meta.theme).toBe('dark');
    expect(deck.meta.font).toBe('serif');
  });

  it('保留文字颜色（含混合 run、主题色与表格）并保持标题纯文本', async () => {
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
      'ppt/theme/theme1.xml',
      `<?xml version="1.0"?><a:theme xmlns:a="a"><a:themeElements><a:clrScheme name="Test">
        <a:dk1><a:srgbClr val="123456"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
        <a:dk2><a:srgbClr val="666666"/></a:dk2><a:lt2><a:srgbClr val="CCCCCC"/></a:lt2>
        <a:accent1><a:srgbClr val="2BC275"/></a:accent1>
      </a:clrScheme></a:themeElements></a:theme>`,
    );
    zip.file(
      'ppt/slides/slide1.xml',
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="6096000" cy="914400"/></a:xfrm></p:spPr>
          <p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="zh-CN"><a:solidFill><a:srgbClr val="F7A986"/></a:solidFill></a:rPr><a:t>彩色标题</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="609600" y="2000000"/><a:ext cx="6000000" cy="1000000"/></a:xfrm></p:spPr>
          <p:txBody><a:bodyPr/>
            <a:p>
              <a:r><a:rPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr><a:t>绿色 &amp; 关键</a:t></a:r>
              <a:r><a:rPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr><a:t>红色片段</a:t></a:r>
              <a:r><a:t>普通片段</a:t></a:r>
            </a:p>
            <a:p>
              <a:r><a:rPr><a:solidFill><a:srgbClr val="0070C0"/></a:solidFill></a:rPr><a:t>conda</a:t></a:r>
              <a:r><a:rPr><a:solidFill><a:srgbClr val="0070C0"/></a:solidFill></a:rPr><a:t> activate &lt;</a:t></a:r>
              <a:r><a:rPr><a:solidFill><a:srgbClr val="0070C0"/></a:solidFill></a:rPr><a:t>环境名</a:t></a:r>
              <a:r><a:rPr><a:solidFill><a:srgbClr val="0070C0"/></a:solidFill></a:rPr><a:t>&gt;</a:t></a:r>
            </a:p>
          </p:txBody></p:sp>
        <p:graphicFrame>
          <p:xfrm><a:off x="1000000" y="3500000"/><a:ext cx="4000000" cy="800000"/></p:xfrm>
          <a:graphic><a:graphicData><a:tbl>
            <a:tblGrid><a:gridCol w="2000000"/></a:tblGrid>
            <a:tr h="600000"><a:tc><a:txBody><a:p><a:r><a:rPr><a:solidFill><a:srgbClr val="0070C0"/></a:solidFill></a:rPr><a:t>蓝色单元格</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
          </a:tbl></a:graphicData></a:graphic>
        </p:graphicFrame>
      </p:spTree></p:cSld></p:sld>`,
    );
    zip.file('ppt/slides/_rels/slide1.xml.rels', `<?xml version="1.0"?><Relationships xmlns="rels"/>`);

    const result = await importPptx(await zip.generateAsync({ type: 'uint8array' }));
    expect(result.markdown).toContain(
      '## <span style="color: #f7a986">彩色标题</span>',
    );
    expect(result.markdown).toContain(
      '<span style="color: #2bc275">绿色 &amp; 关键</span>',
    );
    expect(result.markdown).toContain('<span style="color: #ff0000">红色片段</span>普通片段');
    expect(result.markdown).toContain(
      '<span style="color: #0070c0">conda activate &lt;环境名&gt;</span>',
    );
    expect(result.markdown.match(/color: #0070c0/g)).toHaveLength(2);
    expect(result.markdown).toContain('<span style="color: #0070c0">蓝色单元格</span>');

    const deck = parseDeck(result.markdown);
    expect(getSlideTitle(deck.slides[0])).toBe('彩色标题');
    const patch = result.layout.slides['0'];
    expect(Object.keys(patch?.boxes ?? {}).length).toBeGreaterThanOrEqual(3);
  });

  it('解析 schemeClr 主题色、线型、箭头端类型并提示不支持的几何', async () => {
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
      'ppt/theme/theme1.xml',
      `<?xml version="1.0"?><a:theme xmlns:a="a"><a:themeElements><a:clrScheme name="Test">
        <a:dk1><a:sysClr val="windowText" lastClr="123456"/></a:dk1>
        <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
        <a:dk2><a:srgbClr val="666666"/></a:dk2>
        <a:lt2><a:srgbClr val="CCCCCC"/></a:lt2>
        <a:accent1><a:srgbClr val="2BC275"/></a:accent1>
      </a:clrScheme></a:themeElements></a:theme>`,
    );
    zip.file(
      'ppt/slides/slide1.xml',
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
        <p:cxnSp><p:nvCxnSpPr><p:cNvPr id="2" name="Line"/></p:nvCxnSpPr><p:spPr>
          <a:xfrm><a:off x="1000000" y="1000000"/><a:ext cx="3000000" cy="0"/></a:xfrm>
          <a:prstGeom prst="straightConnector1"/>
          <a:ln w="19050"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>
            <a:prstDash val="sysDot"/><a:tailEnd type="stealth" w="med" len="med"/></a:ln>
        </p:spPr></p:cxnSp>
        <p:sp><p:nvSpPr><p:cNvPr id="3" name="Arrow"/></p:nvSpPr><p:spPr>
          <a:xfrm><a:off x="2000000" y="3000000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm>
          <a:prstGeom prst="rightArrow"/><a:solidFill><a:schemeClr val="accent1"/></a:solidFill>
        </p:spPr><p:txBody><a:bodyPr/><a:p/></p:txBody></p:sp>
      </p:spTree></p:cSld></p:sld>`,
    );
    zip.file('ppt/slides/_rels/slide1.xml.rels', `<?xml version="1.0"?><Relationships xmlns="rels"/>`);

    const result = await importPptx(await zip.generateAsync({ type: 'uint8array' }));
    const elements = result.layout.slides['0']?.elements ?? [];
    const arrow = elements.find((element) => element.type === 'arrow');
    expect(arrow).toBeDefined();
    expect(arrow?.stroke.color).toBe('#123456');
    expect(arrow?.stroke.dash).toBe('dotted');
    expect(arrow?.stroke.width).toBe(2);
    expect(arrow?.type === 'arrow' && arrow.head).toBe('stealth');
    expect(result.warnings.join('；')).toContain('rightArrow');
    expect(elements.some((element) => element.type === 'shape')).toBe(false);
  });

  async function slideZip(
    slideXml: string,
    extras?: (zip: JSZip) => void,
  ): Promise<Uint8Array> {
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
    zip.file('ppt/slides/slide1.xml', slideXml);
    zip.file('ppt/slides/_rels/slide1.xml.rels', `<?xml version="1.0"?><Relationships xmlns="rels"/>`);
    extras?.(zip);
    return zip.generateAsync({ type: 'uint8array' });
  }

  it('把内嵌图表的数据缓存转成 Markdown 表格', async () => {
    const bytes = await slideZip(
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r" xmlns:c="c"><p:cSld><p:spTree>
        <p:graphicFrame>
          <p:xfrm><a:off x="1000000" y="1000000"/><a:ext cx="4000000" cy="3000000"/></p:xfrm>
          <a:graphic><a:graphicData><c:chart r:id="rIdChart"/></a:graphicData></a:graphic>
        </p:graphicFrame>
      </p:spTree></p:cSld></p:sld>`,
      (zip) => {
        zip.file(
          'ppt/slides/_rels/slide1.xml.rels',
          `<Relationships xmlns="rels"><Relationship Id="rIdChart" Type="chart" Target="../charts/chart1.xml"/></Relationships>`,
        );
        zip.file(
          'ppt/charts/chart1.xml',
          `<c:chartSpace xmlns:c="c"><c:chart><c:plotArea><c:barChart>
            <c:ser>
              <c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>销量</c:v></c:pt></c:strCache></c:strRef></c:tx>
              <c:cat><c:strRef><c:strCache>
                <c:pt idx="0"><c:v>Q1</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt>
              </c:strCache></c:strRef></c:cat>
              <c:val><c:numRef><c:numCache>
                <c:pt idx="0"><c:v>120</c:v></c:pt><c:pt idx="1"><c:v>150</c:v></c:pt>
              </c:numCache></c:numRef></c:val>
            </c:ser>
          </c:barChart></c:plotArea></c:chart></c:chartSpace>`,
        );
      },
    );
    const result = await importPptx(bytes);
    expect(result.markdown).toContain('| 类别 | 销量 |');
    expect(result.markdown).toContain('| Q1 | 120 |');
    expect(result.markdown).toContain('| Q2 | 150 |');
  });

  it('把演讲者备注写入 layout 而不污染 Markdown', async () => {
    const bytes = await slideZip(
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="6096000" cy="914400"/></a:xfrm></p:spPr>
          <p:txBody><a:bodyPr/><a:p><a:r><a:t>标题</a:t></a:r></a:p></p:txBody>
        </p:sp>
      </p:spTree></p:cSld></p:sld>`,
      (zip) => {
        zip.file(
          'ppt/slides/_rels/slide1.xml.rels',
          `<Relationships xmlns="rels"><Relationship Id="rIdNotes" Type="notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`,
        );
        zip.file(
          'ppt/notesSlides/notesSlide1.xml',
          `<p:notes xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree>
            <p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Number"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum" idx="12"/></p:nvPr></p:nvSpPr>
              <p:txBody><a:bodyPr/><a:p><a:r><a:t>1</a:t></a:r></a:p></p:txBody></p:sp>
            <p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
              <p:txBody><a:bodyPr/><a:p><a:r><a:t>开场讲稿</a:t></a:r></a:p></p:txBody></p:sp>
          </p:spTree></p:cSld></p:notes>`,
        );
      },
    );
    const result = await importPptx(bytes);
    expect(result.markdown).not.toContain('开场讲稿');
    expect(result.layout.slides['0']?.notes).toBe('开场讲稿');
  });

  it('递归展开组合形状并按组坐标映射子元素', async () => {
    const bytes = await slideZip(
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>
        <p:grpSp>
          <p:nvGrpSpPr><p:cNvPr id="2" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
          <p:grpSpPr><a:xfrm>
            <a:off x="1000000" y="1000000"/><a:ext cx="2000000" cy="2000000"/>
            <a:chOff x="1000000" y="1000000"/><a:chExt cx="2000000" cy="2000000"/>
          </a:xfrm></p:grpSpPr>
          <p:sp><p:nvSpPr><p:cNvPr id="3" name="Text"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
            <p:spPr><a:xfrm><a:off x="1500000" y="1500000"/><a:ext cx="1000000" cy="500000"/></a:xfrm></p:spPr>
            <p:txBody><a:bodyPr/><a:p><a:r><a:t>组内文字</a:t></a:r></a:p></p:txBody></p:sp>
        </p:grpSp>
      </p:spTree></p:cSld></p:sld>`,
    );
    const result = await importPptx(bytes);
    expect(result.markdown).toContain('组内文字');
    expect(result.warnings.join('；')).not.toContain('grpSp');
    const boxes = result.layout.slides['0']?.boxes ?? {};
    const first = Object.values(boxes)[0];
    expect(first).toMatchObject({ x: 157, y: 157, w: 105, h: 52 });
  });

  it('支持无栅格回退的 SVG 图片并保留 alt 描述', async () => {
    const bytes = await slideZip(
      `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r" xmlns:asvg="asvg"><p:cSld><p:spTree>
        <p:pic><p:nvPicPr><p:cNvPr id="2" name="Icon" descr="产品图标"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
          <p:blipFill><a:blip/><a:extLst><a:ext><asvg:svgBlip r:embed="rIdSvg"/></a:ext></a:extLst></p:blipFill>
          <p:spPr><a:xfrm><a:off x="1000000" y="1000000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm></p:spPr>
        </p:pic>
      </p:spTree></p:cSld></p:sld>`,
      (zip) => {
        zip.file(
          'ppt/slides/_rels/slide1.xml.rels',
          `<Relationships xmlns="rels"><Relationship Id="rIdSvg" Type="image" Target="../media/icon.svg"/></Relationships>`,
        );
        zip.file('ppt/media/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
      },
    );
    const result = await importPptx(bytes);
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0]?.name).toBe('image-1.svg');
    expect(result.markdown).toContain('![产品图标](imported_assets/image-1.svg)');
  });
});
