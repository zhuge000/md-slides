/**
 * 核心数据模型。
 * 只描述数据结构，不依赖 React / Tauri / DOM，可被渲染、放映、导出导入复用。
 */

/** 逻辑画布尺寸（逻辑像素） */
export interface SlideSize {
  w: number;
  h: number;
}

/** Markdown 顶层块类型 */
export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'blockquote'
  | 'table'
  | 'code'
  | 'math'
  | 'image'
  | 'mermaid'
  | 'thematicBreak'
  | 'html';

/** Markdown 顶层块：内容来自 md，id 用于绑定布局覆盖 */
export interface Block {
  /** 稳定块 ID：blk_<内容hash前8位>_<同类块出现序号> */
  id: string;
  type: BlockType;
  /** 在原始 md 中的起止偏移，用于画布改字回写 */
  range: { start: number; end: number };
}

/** 页面布局状态：auto 自动流式；frozen 已固化为坐标覆盖 */
export type SlideMode = 'auto' | 'frozen';

/** 一页幻灯片（md 内容块 + 可选布局覆盖合成的结果） */
export interface Slide {
  /** 从 0 开始的页序号，对应 layout.slides 的 key */
  index: number;
  blocks: Block[];
  mode: SlideMode;
}

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  w: number;
  h: number;
}

export type DashStyle = 'solid' | 'dashed' | 'dotted';

export interface StrokeStyle {
  color: string;
  /** 逻辑像素 */
  width: number;
  dash: DashStyle;
}

export interface TextStyle {
  fontSize?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
}

/** 动效类型 */
export type AnimEffectType = 'appear' | 'fade' | 'flyIn' | 'wipe' | 'zoom';
export type AnimTrigger = 'click' | 'after' | 'with';

export interface AnimEffect {
  effect: AnimEffectType;
  direction?: 'left' | 'right' | 'up' | 'down';
  trigger: AnimTrigger;
  durationMs: number;
  delayMs?: number;
}

export interface AnimSpec {
  in?: AnimEffect;
  out?: AnimEffect;
}

/** 对某个 md 块的布局覆盖 */
export interface BlockOverride extends Box {
  style?: TextStyle;
  anim?: AnimSpec;
}

/** 自由元素类型（只存在于 layout.json，不属于 md 内容） */
export type ElementType = 'shape' | 'arrow' | 'divider' | 'text' | 'image' | 'table';

export interface BaseElement {
  id: string;
  /** 图层顺序，越大越靠上 */
  z: number;
  anim?: AnimSpec;
}

export interface ShapeElement extends BaseElement {
  type: 'shape';
  shape: 'rect' | 'ellipse' | 'roundRect';
  x: number;
  y: number;
  w: number;
  h: number;
  /** 颜色值或 none */
  fill: string;
  stroke?: StrokeStyle;
  radius?: number;
  /** 旋转角度（度，顺时针为正，围绕元素中心） */
  rotation?: number;
}

export type ArrowHead = 'none' | 'triangle' | 'stealth' | 'diamond' | 'oval';

export interface ArrowElement extends BaseElement {
  type: 'arrow';
  from: [number, number];
  to: [number, number];
  stroke: StrokeStyle;
  head: ArrowHead;
  tail?: ArrowHead;
  curve?: boolean;
}

export interface DividerElement extends BaseElement {
  type: 'divider';
  from: [number, number];
  to: [number, number];
  stroke: StrokeStyle;
}

export interface TextElement extends BaseElement {
  type: 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  style?: TextStyle;
  /** 旋转角度（度） */
  rotation?: number;
}

/** 图片裁切区域（相对原图宽高归一化坐标，范围 0~1） */
export interface ImageCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageElement extends BaseElement {
  type: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  /** 项目内相对路径 */
  src: string;
  fit?: 'contain' | 'cover' | 'fill';
  /** 可选裁切区域；缺省/删除表示恢复完整原图 */
  crop?: ImageCrop;
  /** 旋转角度（度） */
  rotation?: number;
  /** 若由 Markdown 图片块转为自由元素，记录来源块 ID，删除元素时恢复显示 */
  sourceBlockId?: string;
  /** 来源图片在“同 src 的 Markdown 图片”中的出现序号（默认 0），用于稳定隐藏原图 */
  sourceOccurrence?: number;
}

export interface TableCell {
  text: string;
}

export interface TableElement extends BaseElement {
  type: 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  rows: TableCell[][];
  style?: {
    fontSize?: number;
    color?: string;
    borderColor?: string;
  };
  /** 旋转角度（度） */
  rotation?: number;
}

export type SlideElement =
  | ShapeElement
  | ArrowElement
  | DividerElement
  | TextElement
  | ImageElement
  | TableElement;

/** 单页覆盖数据 */
export interface SlidePatch {
  mode: 'frozen';
  boxes?: Record<string, BlockOverride>;
  elements?: SlideElement[];
  /** 按内容块 ID 保存的动效，独立于是否冻结坐标 */
  blockAnims?: Record<string, AnimSpec>;
  /** 动画目标播放顺序（block:<id> / element:<id>）；未列出的目标按自然顺序追加 */
  animOrder?: string[];
  /** 被转为自由元素后隐藏的原始 Markdown 块 ID */
  hiddenBlocks?: string[];
  /** 演讲者备注（仅演讲者视图显示，不进入正常放映与 PPTX/PDF 导出） */
  notes?: string;
}

/** layout.json 顶层结构 */
export interface LayoutPatch {
  version: 1;
  slideSize: SlideSize;
  slides: Record<string, SlidePatch>;
}
