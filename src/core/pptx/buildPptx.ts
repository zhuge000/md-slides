/**
 * 场景模型 → PPTX 文件字节。
 * 只依赖 PptxGenJS，不依赖 DOM / Tauri，可在 Node 单元测试中运行。
 */
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import type { AnimSpec } from '@/core/model/types';
import { buildAnimationTimingXml } from './animationXml';
import type {
  SceneFill,
  SceneLineItem,
  SceneParagraph,
  SceneShapeItem,
  SceneStroke,
  SceneTableItem,
  SceneTextItem,
  SlideScene,
} from './scene';
import { parseCssColor, pxToInch, pxToPt } from './scene';

export interface BuildPptxOptions {
  title?: string;
}

const DEFAULT_FONT = 'Microsoft YaHei';

function dashToPptx(dash: SceneStroke['dash']): 'solid' | 'dash' | 'sysDot' {
  if (dash === 'dashed') return 'dash';
  if (dash === 'dotted') return 'sysDot';
  return 'solid';
}

function toPptxFill(fill: SceneFill | undefined): PptxGenJS.ShapeFillProps | undefined {
  if (!fill) return undefined;
  return fill.transparency ? { color: fill.color, transparency: fill.transparency } : { color: fill.color };
}

function toPptxLine(stroke: SceneStroke | undefined): PptxGenJS.ShapeLineProps | undefined {
  if (!stroke) return undefined;
  return {
    color: stroke.color,
    width: pxToPt(stroke.width),
    dashType: dashToPptx(stroke.dash),
    transparency: stroke.transparency,
  };
}

function toPptxTextRuns(
  item: SceneTextItem,
): PptxGenJS.TextProps[] {
  const props: PptxGenJS.TextProps[] = [];
  const paragraphs = item.paragraphs.length > 0 ? item.paragraphs : [{ runs: [{ text: '' }] }];
  paragraphs.forEach((paragraph: SceneParagraph, pIndex: number) => {
    const runs = paragraph.runs.length > 0 ? paragraph.runs : [{ text: '' }];
    runs.forEach((run, rIndex) => {
      const isLastRun = rIndex === runs.length - 1;
      const isLastParagraph = pIndex === paragraphs.length - 1;
      const options: PptxGenJS.TextPropsOptions = {
        fontSize: pxToPt(run.fontSize ?? paragraph.fontSize ?? item.fontSize),
        color: (paragraph.color ?? item.color).replace('#', ''),
        fontFace: run.fontFace ?? paragraph.fontFace ?? item.fontFace ?? DEFAULT_FONT,
        bold: run.bold ?? paragraph.bold,
        italic: run.italic,
        underline: run.underline ? { style: 'sng' } : undefined,
        strike: run.strike,
        align: paragraph.align ?? item.align,
        breakLine: !isLastRun || !isLastParagraph,
      };
      if (run.color) options.color = run.color.replace('#', '');
      if (rIndex === 0 && paragraph.bullet) {
        options.bullet = paragraph.bullet === 'number' ? { type: 'number' } : true;
      }
      if (rIndex === 0 && paragraph.level) options.indentLevel = paragraph.level;
      props.push({ text: run.text, options });
    });
  });
  return props;
}

type NamedOptions = { objectName?: string };

function addTextItem(slide: PptxGenJS.Slide, item: SceneTextItem, objectName: string): void {
  const options: PptxGenJS.TextPropsOptions & NamedOptions = {
    objectName,
    x: pxToInch(item.x),
    y: pxToInch(item.y),
    w: pxToInch(Math.max(item.w, 1)),
    h: pxToInch(Math.max(item.h, 1)),
    valign: item.valign ?? 'top',
    margin: item.margin !== undefined ? pxToPt(item.margin) : 0,
    fit: 'none',
    wrap: true,
    lineSpacingMultiple: item.lineSpacingMultiple ?? 1.15,
    fill: toPptxFill(item.fill),
    line: toPptxLine(item.line),
    rotate: item.rotation,
  };
  slide.addText(toPptxTextRuns(item), options);
}

function addTableItem(slide: PptxGenJS.Slide, item: SceneTableItem, objectName: string): void {
  const rows: PptxGenJS.TableRow[] = item.rows.map((row) =>
    row.map((cell) => ({
      text: cell.text,
      options: {
        bold: cell.bold,
        align: cell.align ?? 'left',
        color: cell.color?.replace('#', ''),
        fill: toPptxFill(cell.fill),
        fontSize: cell.fontSize !== undefined ? pxToPt(cell.fontSize) : undefined,
      },
    })),
  );
  const colW = item.colW && item.colW.length > 0 ? item.colW.map((w) => pxToInch(w)) : undefined;
  const rowH = item.rowH && item.rowH.length > 0 ? item.rowH.map((h) => pxToInch(h)) : undefined;
  const options: PptxGenJS.TableProps & NamedOptions = {
    objectName,
    x: pxToInch(item.x),
    y: pxToInch(item.y),
    w: pxToInch(item.w),
    colW,
    rowH,
    fontSize: pxToPt(item.fontSize),
    color: item.color.replace('#', ''),
    fontFace: item.fontFace ?? DEFAULT_FONT,
    border: { type: 'solid', color: item.borderColor.replace('#', ''), pt: 0.75 },
    autoPage: false,
    valign: 'middle',
    margin: 0.04,
  };
  slide.addTable(rows, options);
}

function addShapeItem(
  slide: PptxGenJS.Slide,
  pptx: PptxGenJS,
  item: SceneShapeItem,
  objectName: string,
): void {
  const shapeType =
    item.shape === 'ellipse'
      ? pptx.ShapeType.ellipse
      : item.shape === 'roundRect'
        ? pptx.ShapeType.roundRect
        : pptx.ShapeType.rect;
  const options: PptxGenJS.ShapeProps & NamedOptions = {
    objectName,
    x: pxToInch(item.x),
    y: pxToInch(item.y),
    w: pxToInch(Math.max(item.w, 1)),
    h: pxToInch(Math.max(item.h, 1)),
    fill: toPptxFill(item.fill) ?? { color: 'FFFFFF', transparency: 100 },
    line: toPptxLine(item.stroke) ?? { color: 'FFFFFF', transparency: 100, width: 0.75 },
    rotate: item.rotation,
  };
  if (item.shape === 'roundRect') {
    const shorter = Math.max(1, Math.min(item.w, item.h));
    options.rectRadius = Math.min(0.5, (item.radius ?? 12) / shorter);
  }
  slide.addShape(shapeType, options);
}

function addLineItem(
  slide: PptxGenJS.Slide,
  pptx: PptxGenJS,
  item: SceneLineItem,
  objectName: string,
): void {
  const [x1, y1] = item.from;
  const [x2, y2] = item.to;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.max(Math.abs(dx), 0.5);
  const h = Math.max(Math.abs(dy), 0.5);

  // 计算 SVG 路径起点（左端）对应的是 from 还是 to，据此分配箭头
  let beginIsFrom = true;
  if (x1 > x2) beginIsFrom = false;
  else if (x1 === x2 && y1 > y2) beginIsFrom = false;
  const beginArrow = beginIsFrom ? item.tail : item.head;
  const endArrow = beginIsFrom ? item.head : item.tail;

  const options: PptxGenJS.ShapeProps & NamedOptions = {
    objectName,
    x: pxToInch(x),
    y: pxToInch(y),
    w: pxToInch(w),
    h: pxToInch(h),
    flipV: dx * dy < 0,
    line: {
      color: item.stroke.color,
      width: pxToPt(item.stroke.width),
      dashType: dashToPptx(item.stroke.dash),
      transparency: item.stroke.transparency,
      beginArrowType: beginArrow ? 'triangle' : 'none',
      endArrowType: endArrow ? 'triangle' : 'none',
    },
  };
  slide.addShape(pptx.ShapeType.line, options);
}

function addSceneItem(
  slide: PptxGenJS.Slide,
  pptx: PptxGenJS,
  item: SlideScene['items'][number],
  objectName: string,
): void {
  switch (item.kind) {
    case 'text':
      addTextItem(slide, item, objectName);
      break;
    case 'table':
      addTableItem(slide, item, objectName);
      break;
    case 'image':
      slide.addImage({
        objectName,
        data: item.data,
        x: pxToInch(item.x),
        y: pxToInch(item.y),
        w: pxToInch(Math.max(item.w, 1)),
        h: pxToInch(Math.max(item.h, 1)),
        altText: item.alt,
        rotate: item.rotation,
      } as PptxGenJS.ImageProps & NamedOptions);
      break;
    case 'video':
      slide.addMedia({
        objectName,
        type: 'video',
        data: item.data,
        cover: item.cover,
        extn: 'mp4',
        x: pxToInch(item.x),
        y: pxToInch(item.y),
        w: pxToInch(Math.max(item.w, 1)),
        h: pxToInch(Math.max(item.h, 1)),
      } as PptxGenJS.MediaProps & NamedOptions);
      break;
    case 'shape':
      addShapeItem(slide, pptx, item, objectName);
      break;
    case 'line':
      addLineItem(slide, pptx, item, objectName);
      break;
  }
}

interface SlideAnimationEntry {
  objectName: string;
  anim: AnimSpec;
}

async function injectSlideAnimations(
  output: Uint8Array,
  animationsBySlide: SlideAnimationEntry[][],
): Promise<Uint8Array> {
  if (!animationsBySlide.some((entries) => entries.length > 0)) return output;
  const zip = await JSZip.loadAsync(output);
  let modified = false;

  for (let index = 0; index < animationsBySlide.length; index += 1) {
    const entries = animationsBySlide[index];
    if (entries.length === 0) continue;
    const fileName = `ppt/slides/slide${index + 1}.xml`;
    const file = zip.file(fileName);
    if (!file) continue;
    let xml = await file.async('string');
    const nameToId = new Map<string, string>();
    const tagRe = /<p:cNvPr\b[^>]*>/g;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(xml)) !== null) {
      const idMatch = /\bid="([^"]+)"/.exec(match[0]);
      const nameMatch = /\bname="([^"]+)"/.exec(match[0]);
      if (idMatch && nameMatch) nameToId.set(nameMatch[1], idMatch[1]);
    }
    const targets = entries
      .map((entry) => ({
        shapeId: nameToId.get(entry.objectName) ?? '',
        anim: entry.anim,
      }))
      .filter((target) => target.shapeId);
    const timing = buildAnimationTimingXml(targets);
    if (!timing) continue;
    xml = xml.replace(/<p:timing\b[\s\S]*?<\/p:timing>/g, '');
    const closingIndex = xml.lastIndexOf('</p:sld>');
    if (closingIndex < 0) continue;
    xml = `${xml.slice(0, closingIndex)}${timing}${xml.slice(closingIndex)}`;
    zip.file(fileName, xml);
    modified = true;
  }

  if (!modified) return output;
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** 将页面场景列表生成 PPTX 字节 */
export async function buildPptx(
  scenes: SlideScene[],
  options: BuildPptxOptions = {},
): Promise<Uint8Array> {
  if (scenes.length === 0) {
    throw new Error('没有可导出的页面');
  }
  const pptx = new PptxGenJS();
  const first = scenes[0];
  pptx.defineLayout({
    name: 'MD_PPT',
    width: pxToInch(first.width),
    height: pxToInch(first.height),
  });
  pptx.layout = 'MD_PPT';
  if (options.title) pptx.title = options.title;

  const animationsBySlide: SlideAnimationEntry[][] = [];
  scenes.forEach((scene, sceneIndex) => {
    const slide = pptx.addSlide();
    const background = parseCssColor(scene.background ?? '#ffffff');
    slide.background = { color: background?.hex ?? 'FFFFFF' };
    const animationEntries: SlideAnimationEntry[] = [];
    scene.items.forEach((item, itemIndex) => {
      const objectName = `md-slides-${sceneIndex}-${itemIndex}`;
      addSceneItem(slide, pptx, item, objectName);
      if (item.anim && (item.anim.in || item.anim.out)) {
        animationEntries.push({ objectName, anim: item.anim });
      }
    });
    animationsBySlide.push(animationEntries);
  });

  const output = await pptx.write({ outputType: 'uint8array' });
  let bytes: Uint8Array;
  if (output instanceof Uint8Array) bytes = output;
  else if (output instanceof ArrayBuffer) bytes = new Uint8Array(output);
  else throw new Error('PPTX 生成结果格式不符合预期');
  return injectSlideAnimations(bytes, animationsBySlide);
}
