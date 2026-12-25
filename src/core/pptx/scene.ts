/**
 * PPTX 导出中间场景模型：DOM 测量结果与 layout patch 映射为纯数据，
 * 由 buildPptx 统一转换为 PPTX 元素。坐标单位为逻辑像素（1px = 9525 EMU）。
 */
import type { AnimSpec } from '@/core/model/types';

interface SceneAnimMeta {
  /** 动效规格（不参与 PDF 光栅化，仅用于 PPTX 动画面板映射） */
  anim?: AnimSpec;
  /** 动画目标标识（block:<id> / element:<id>） */
  animTarget?: string;
}

export interface SceneFill {
  /** 6 位十六进制颜色（不含 #） */
  color: string;
  /** 透明度 0-100 */
  transparency?: number;
}

export interface SceneStroke {
  color: string;
  /** 逻辑像素 */
  width: number;
  dash: 'solid' | 'dashed' | 'dotted';
  transparency?: number;
}

export interface SceneRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  /** 行内覆盖字号（逻辑像素），未设置时沿用段落字号 */
  fontSize?: number;
  fontFace?: string;
}

export interface SceneParagraph {
  runs: SceneRun[];
  bullet?: 'bullet' | 'number' | null;
  level?: number;
  align?: 'left' | 'center' | 'right';
  /** 逻辑像素 */
  fontSize?: number;
  color?: string;
  bold?: boolean;
  fontFace?: string;
}

export interface SceneTextItem extends SceneAnimMeta {
  kind: 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  paragraphs: SceneParagraph[];
  /** 默认字体 */
  fontFace?: string;
  /** 逻辑像素 */
  fontSize: number;
  color: string;
  align?: 'left' | 'center' | 'right';
  fill?: SceneFill;
  line?: SceneStroke;
  /** 文本框内边距（逻辑像素） */
  margin?: number;
  valign?: 'top' | 'middle' | 'bottom';
  lineSpacingMultiple?: number;
  /** 实测行高（逻辑像素，用于离屏光栅化导出 PDF 等） */
  lineHeight?: number;
  /** 旋转角度（度） */
  rotation?: number;
}

export interface SceneTableCell {
  text: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  fill?: SceneFill;
  color?: string;
  /** 逻辑像素 */
  fontSize?: number;
}

export interface SceneTableItem extends SceneAnimMeta {
  kind: 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  rows: SceneTableCell[][];
  /** 列宽（逻辑像素） */
  colW?: number[];
  /** 行高（逻辑像素） */
  rowH?: number[];
  /** 逻辑像素 */
  fontSize: number;
  color: string;
  borderColor: string;
  fontFace?: string;
}

export interface SceneImageItem extends SceneAnimMeta {
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  /** data URL */
  data: string;
  alt?: string;
  /** 旋转角度（度） */
  rotation?: number;
}

/** 视频块：PPTX 内嵌可播放媒体，其余导出用首帧封面 */
export interface SceneVideoItem extends SceneAnimMeta {
  kind: 'video';
  x: number;
  y: number;
  w: number;
  h: number;
  /** mp4 文件 data URL（base64） */
  data: string;
  /** 首帧图片 data URL，用作封面与光栅导出 */
  cover: string;
  alt?: string;
  rotation?: number;
}

export interface SceneShapeItem extends SceneAnimMeta {
  kind: 'shape';
  shape: 'rect' | 'ellipse' | 'roundRect';
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: SceneFill;
  stroke?: SceneStroke;
  /** 圆角半径（逻辑像素） */
  radius?: number;
  /** 旋转角度（度） */
  rotation?: number;
}

export interface SceneLineItem extends SceneAnimMeta {
  kind: 'line';
  from: [number, number];
  to: [number, number];
  stroke: SceneStroke;
  /** 终点箭头 */
  head?: boolean;
  /** 起点箭头 */
  tail?: boolean;
}

export type SceneItem =
  | SceneTextItem
  | SceneTableItem
  | SceneImageItem
  | SceneVideoItem
  | SceneShapeItem
  | SceneLineItem;

export interface SlideScene {
  index: number;
  width: number;
  height: number;
  background?: string;
  items: SceneItem[];
  /** 溢出等导出提示 */
  warnings: string[];
}

/** 逻辑像素 → 英寸（96 DPI） */
export function pxToInch(px: number): number {
  return px / 96;
}

/** 逻辑像素 → 磅（96 DPI 下 1px = 0.75pt） */
export function pxToPt(px: number): number {
  return px * 0.75;
}

export interface ParsedColor {
  hex: string;
  alpha: number;
}

/**
 * 解析 CSS 颜色（hex / rgb / rgba）为 6 位 hex 与 alpha。
 * 无法解析或完全透明时返回 null。
 */
export function parseCssColor(input: string | null | undefined): ParsedColor | null {
  if (!input) return null;
  const value = input.trim().toLowerCase();
  if (!value || value === 'transparent' || value === 'none') return null;

  if (value.startsWith('#')) {
    const raw = value.slice(1);
    if (raw.length === 3) {
      const hex = raw
        .split('')
        .map((ch) => `${ch}${ch}`)
        .join('');
      return { hex: hex.toUpperCase(), alpha: 1 };
    }
    if (raw.length === 6) return { hex: raw.toUpperCase(), alpha: 1 };
    if (raw.length === 8) {
      const alpha = parseInt(raw.slice(6, 8), 16) / 255;
      if (alpha <= 0) return null;
      return { hex: raw.slice(0, 6).toUpperCase(), alpha };
    }
    return null;
  }

  const match = value.match(/^rgba?\(([^)]+)\)$/);
  if (match) {
    const parts = match[1].split(/[,\s/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const channels = parts.slice(0, 3).map((part) => {
      if (part.endsWith('%')) {
        return Math.round((parseFloat(part) / 100) * 255);
      }
      return Math.round(parseFloat(part));
    });
    if (channels.some((channel) => Number.isNaN(channel))) return null;
    let alpha = 1;
    if (parts.length >= 4) {
      alpha = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    }
    if (Number.isNaN(alpha) || alpha <= 0) return null;
    const hex = channels
      .map((channel) => Math.max(0, Math.min(255, channel)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    return { hex, alpha: Math.min(1, alpha) };
  }

  return null;
}

/** 将 CSS 颜色转为场景填充 */
export function toSceneFill(input: string | null | undefined): SceneFill | undefined {
  const parsed = parseCssColor(input);
  if (!parsed) return undefined;
  const transparency = Math.round((1 - parsed.alpha) * 100);
  return transparency > 0 ? { color: parsed.hex, transparency } : { color: parsed.hex };
}

/** 将 CSS 颜色与线宽转为场景描边 */
export function toSceneStroke(
  input: string | null | undefined,
  widthPx: number,
  dash: 'solid' | 'dashed' | 'dotted' = 'solid',
): SceneStroke | undefined {
  const parsed = parseCssColor(input);
  if (!parsed || widthPx <= 0) return undefined;
  const transparency = Math.round((1 - parsed.alpha) * 100);
  return transparency > 0
    ? { color: parsed.hex, width: widthPx, dash, transparency }
    : { color: parsed.hex, width: widthPx, dash };
}
