/**
 * layout.json 的读取、校验、回退与序列化。
 * 校验失败、版本不识别时回退为空布局，并保留原文件不被覆盖。
 */
import type { LayoutPatch, SlidePatch, SlideSize } from '@/core/model/types';

export type LayoutStatus = 'ok' | 'missing' | 'invalid' | 'unsupported';

export interface LayoutLoadResult {
  status: LayoutStatus;
  patch: LayoutPatch;
  message: string | null;
  /** 是否允许把当前 patch 写回原文件；false 表示原文件存在但不可识别，需要保留 */
  writable: boolean;
}

const DEFAULT_SLIDE_SIZE: SlideSize = { w: 1280, h: 720 };
const ELEMENT_TYPES = new Set(['shape', 'arrow', 'divider', 'text', 'image', 'table']);
const ALIGN_VALUES = new Set(['left', 'center', 'right']);
const DASH_VALUES = new Set(['solid', 'dashed', 'dotted']);
const ARROW_HEADS = new Set(['none', 'triangle', 'stealth', 'diamond', 'oval']);
const EFFECT_VALUES = new Set(['appear', 'fade', 'flyIn', 'wipe', 'zoom']);
const TRIGGER_VALUES = new Set(['click', 'after', 'with']);
const DIRECTION_VALUES = new Set(['left', 'right', 'up', 'down']);

export function createEmptyLayout(slideSize: SlideSize = DEFAULT_SLIDE_SIZE): LayoutPatch {
  return { version: 1, slideSize: { ...slideSize }, slides: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function isPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && isFiniteNumber(value[0]) && isFiniteNumber(value[1]);
}

function validateStroke(value: unknown): string | null {
  if (!isRecord(value)) return 'stroke 必须是对象';
  if (typeof value.color !== 'string') return 'stroke.color 必须是字符串';
  if (!isPositiveNumber(value.width)) return 'stroke.width 必须是正数';
  if (typeof value.dash !== 'string' || !DASH_VALUES.has(value.dash)) {
    return 'stroke.dash 不合法';
  }
  return null;
}

function validateStyle(value: unknown): string | null {
  if (!isRecord(value)) return 'style 必须是对象';
  if (value.fontSize !== undefined && !isPositiveNumber(value.fontSize)) {
    return 'style.fontSize 必须是正数';
  }
  if (value.color !== undefined && typeof value.color !== 'string') {
    return 'style.color 必须是字符串';
  }
  if (value.align !== undefined && (typeof value.align !== 'string' || !ALIGN_VALUES.has(value.align))) {
    return 'style.align 不合法';
  }
  return null;
}

function validateEffect(value: unknown): string | null {
  if (!isRecord(value)) return 'anim 效果必须是对象';
  if (typeof value.effect !== 'string' || !EFFECT_VALUES.has(value.effect)) {
    return 'anim.effect 不合法';
  }
  if (typeof value.trigger !== 'string' || !TRIGGER_VALUES.has(value.trigger)) {
    return 'anim.trigger 不合法';
  }
  if (!isPositiveNumber(value.durationMs)) return 'anim.durationMs 必须是正数';
  if (value.delayMs !== undefined && (!isFiniteNumber(value.delayMs) || value.delayMs < 0)) {
    return 'anim.delayMs 不合法';
  }
  if (
    value.direction !== undefined &&
    (typeof value.direction !== 'string' || !DIRECTION_VALUES.has(value.direction))
  ) {
    return 'anim.direction 不合法';
  }
  return null;
}

function validateAnim(value: unknown): string | null {
  if (!isRecord(value)) return 'anim 必须是对象';
  if (value.in !== undefined) {
    const error = validateEffect(value.in);
    if (error) return `anim.in：${error}`;
  }
  if (value.out !== undefined) {
    const error = validateEffect(value.out);
    if (error) return `anim.out：${error}`;
  }
  return null;
}

function validateBoxOverride(value: unknown, index: number): string | null {
  const label = `boxes[${index}]`;
  if (!isRecord(value)) return `${label} 必须是对象`;
  if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return `${label} 坐标不合法`;
  if (!isPositiveNumber(value.w) || !isPositiveNumber(value.h)) return `${label} 尺寸不合法`;
  if (value.style !== undefined) {
    const error = validateStyle(value.style);
    if (error) return `${label}.${error}`;
  }
  if (value.anim !== undefined) {
    const error = validateAnim(value.anim);
    if (error) return `${label}.${error}`;
  }
  return null;
}

function validateElement(value: unknown, index: number): string | null {
  const label = `elements[${index}]`;
  if (!isRecord(value)) return `${label} 必须是对象`;
  if (typeof value.id !== 'string' || value.id.length === 0) return `${label}.id 不合法`;
  if (typeof value.type !== 'string' || !ELEMENT_TYPES.has(value.type)) {
    return `${label}.type 不合法`;
  }
  if (!isFiniteNumber(value.z)) return `${label}.z 必须是数字`;
  if (value.rotation !== undefined && !isFiniteNumber(value.rotation)) {
    return `${label}.rotation 必须是数字`;
  }
  if (value.anim !== undefined) {
    const error = validateAnim(value.anim);
    if (error) return `${label}.${error}`;
  }

  switch (value.type) {
    case 'shape': {
      if (typeof value.shape !== 'string' || !['rect', 'ellipse', 'roundRect'].includes(value.shape)) {
        return `${label}.shape 不合法`;
      }
      if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return `${label} 坐标不合法`;
      if (!isPositiveNumber(value.w) || !isPositiveNumber(value.h)) return `${label} 尺寸不合法`;
      if (typeof value.fill !== 'string') return `${label}.fill 必须是字符串`;
      if (value.stroke !== undefined) {
        const error = validateStroke(value.stroke);
        if (error) return `${label}.${error}`;
      }
      return null;
    }
    case 'arrow':
    case 'divider': {
      if (!isPoint(value.from) || !isPoint(value.to)) return `${label} 起止点不合法`;
      const error = validateStroke(value.stroke);
      if (error) return `${label}.${error}`;
      if (value.type === 'arrow') {
        if (typeof value.head !== 'string' || !ARROW_HEADS.has(value.head)) {
          return `${label}.head 不合法`;
        }
        if (value.tail !== undefined && (typeof value.tail !== 'string' || !ARROW_HEADS.has(value.tail))) {
          return `${label}.tail 不合法`;
        }
      }
      return null;
    }
    case 'text': {
      if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return `${label} 坐标不合法`;
      if (!isPositiveNumber(value.w) || !isPositiveNumber(value.h)) return `${label} 尺寸不合法`;
      if (typeof value.text !== 'string') return `${label}.text 必须是字符串`;
      if (value.style !== undefined) {
        const error = validateStyle(value.style);
        if (error) return `${label}.${error}`;
      }
      return null;
    }
    case 'image': {
      if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return `${label} 坐标不合法`;
      if (!isPositiveNumber(value.w) || !isPositiveNumber(value.h)) return `${label} 尺寸不合法`;
      if (typeof value.src !== 'string' || value.src.length === 0) return `${label}.src 不合法`;
      if (value.sourceBlockId !== undefined && typeof value.sourceBlockId !== 'string') {
        return `${label}.sourceBlockId 必须是字符串`;
      }
      if (
        value.sourceOccurrence !== undefined &&
        (typeof value.sourceOccurrence !== 'number' ||
          !Number.isInteger(value.sourceOccurrence) ||
          value.sourceOccurrence < 0)
      ) {
        return `${label}.sourceOccurrence 必须是非负整数`;
      }
      if (value.crop !== undefined) {
        if (!isRecord(value.crop)) return `${label}.crop 必须是对象`;
        const { x, y, w, h } = value.crop;
        if (
          !isFiniteNumber(x) ||
          !isFiniteNumber(y) ||
          !isFiniteNumber(w) ||
          !isFiniteNumber(h) ||
          x < 0 ||
          y < 0 ||
          w <= 0 ||
          h <= 0 ||
          x + w > 1.001 ||
          y + h > 1.001
        ) {
          return `${label}.crop 必须是 0~1 范围内的有效裁切区域`;
        }
      }
      return null;
    }
    case 'table': {
      if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return `${label} 坐标不合法`;
      if (!isPositiveNumber(value.w) || !isPositiveNumber(value.h)) return `${label} 尺寸不合法`;
      if (!Array.isArray(value.rows)) return `${label}.rows 必须是数组`;
      const rowsOk = value.rows.every(
        (row) =>
          Array.isArray(row) &&
          row.every((cell) => isRecord(cell) && typeof cell.text === 'string'),
      );
      if (!rowsOk) return `${label}.rows 结构不合法`;
      return null;
    }
    default:
      return `${label}.type 不合法`;
  }
}

function validateSlidePatch(value: unknown, key: string): string | null {
  if (!isRecord(value)) return `slides[${key}] 必须是对象`;
  if (value.mode !== 'frozen') return `slides[${key}].mode 必须为 frozen`;
  if (value.boxes !== undefined) {
    if (!isRecord(value.boxes)) return `slides[${key}].boxes 必须是对象`;
    for (const [blockId, box] of Object.entries(value.boxes)) {
      const error = validateBoxOverride(box, 0);
      if (error) return `slides[${key}].boxes.${blockId}：${error}`;
    }
  }
  if (value.elements !== undefined) {
    if (!Array.isArray(value.elements)) return `slides[${key}].elements 必须是数组`;
    for (let index = 0; index < value.elements.length; index += 1) {
      const error = validateElement(value.elements[index], index);
      if (error) return `slides[${key}].${error}`;
    }
  }
  if (value.blockAnims !== undefined) {
    if (!isRecord(value.blockAnims)) return `slides[${key}].blockAnims 必须是对象`;
    for (const [blockId, anim] of Object.entries(value.blockAnims)) {
      const error = validateAnim(anim);
      if (error) return `slides[${key}].blockAnims.${blockId}：${error}`;
    }
  }
  if (value.animOrder !== undefined) {
    if (
      !Array.isArray(value.animOrder) ||
      !value.animOrder.every((id) => typeof id === 'string')
    ) {
      return `slides[${key}].animOrder 必须是字符串数组`;
    }
  }
  if (value.hiddenBlocks !== undefined) {
    if (
      !Array.isArray(value.hiddenBlocks) ||
      !value.hiddenBlocks.every((id) => typeof id === 'string')
    ) {
      return `slides[${key}].hiddenBlocks 必须是字符串数组`;
    }
  }
  if (value.notes !== undefined && typeof value.notes !== 'string') {
    return `slides[${key}].notes 必须是字符串`;
  }
  return null;
}

/** 为手写 JSON 中常见的省略字段补默认值，避免整份布局因单个可选字段失效 */
function normalizeStrokeValue(value: unknown, fallbackColor: string, fallbackWidth = 3): unknown {
  if (value === undefined) return { color: fallbackColor, width: fallbackWidth, dash: 'solid' };
  if (!isRecord(value)) return value;
  return {
    ...value,
    color: value.color ?? fallbackColor,
    width: value.width ?? fallbackWidth,
    dash: value.dash ?? 'solid',
  };
}

function normalizeElement(value: unknown, index: number): unknown {
  if (!isRecord(value)) return value;
  const element: Record<string, unknown> = { ...value };
  if (element.z === undefined) element.z = index;
  if (element.rotation === undefined) delete element.rotation;

  switch (element.type) {
    case 'shape':
      if (element.shape === undefined) element.shape = 'rect';
      if (element.shape === 'circle') element.shape = 'ellipse';
      if (element.fill === undefined) element.fill = 'none';
      if (element.stroke !== undefined) {
        element.stroke = normalizeStrokeValue(element.stroke, '#e8463a');
      }
      break;
    case 'arrow':
      if (element.head === undefined) element.head = 'triangle';
      element.stroke = normalizeStrokeValue(element.stroke, '#e8463a');
      break;
    case 'divider':
      element.stroke = normalizeStrokeValue(element.stroke, '#64748b', 2);
      break;
    case 'image':
      if (element.fit === undefined) element.fit = 'contain';
      break;
    default:
      break;
  }
  return element;
}

function normalizeLayoutData(data: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(data.slides)) return data;
  const slides: Record<string, unknown> = {};
  for (const [key, patch] of Object.entries(data.slides)) {
    if (!isRecord(patch)) {
      slides[key] = patch;
      continue;
    }
    const nextPatch: Record<string, unknown> = { ...patch };
    if (Array.isArray(patch.elements)) {
      nextPatch.elements = patch.elements.map((element, index) => normalizeElement(element, index));
    }
    slides[key] = nextPatch;
  }
  return { ...data, slides };
}

function invalidResult(fallbackSize: SlideSize, message: string): LayoutLoadResult {
  return {
    status: 'invalid',
    patch: createEmptyLayout(fallbackSize),
    message,
    writable: false,
  };
}

/**
 * 解析 layout.json 文本。
 * - missing：全量自动排版，可写
 * - ok：校验通过
 * - invalid / unsupported：回退为空布局，原文件不可自动覆盖
 */
export function parseLayout(raw: string | null, fallbackSize: SlideSize = DEFAULT_SLIDE_SIZE): LayoutLoadResult {
  if (raw === null || raw.trim() === '') {
    return {
      status: 'missing',
      patch: createEmptyLayout(fallbackSize),
      message: null,
      writable: true,
    };
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return invalidResult(fallbackSize, `layout.json 不是合法 JSON：${detail}`);
  }

  if (!isRecord(data)) return invalidResult(fallbackSize, 'layout.json 顶层必须是对象');

  if (data.version !== 1) {
    if (typeof data.version === 'number') {
      return {
        status: 'unsupported',
        patch: createEmptyLayout(fallbackSize),
        message: `layout.json 版本为 ${data.version}，当前仅支持 version 1，已按自动排版显示`,
        writable: false,
      };
    }
    return invalidResult(fallbackSize, 'layout.json 缺少合法的 version 字段');
  }

  if (!isRecord(data.slideSize) || !isPositiveNumber(data.slideSize.w) || !isPositiveNumber(data.slideSize.h)) {
    return invalidResult(fallbackSize, 'layout.json 的 slideSize 不合法');
  }
  if (!isRecord(data.slides)) return invalidResult(fallbackSize, 'layout.json 的 slides 必须是对象');

  const normalized = normalizeLayoutData(data);

  for (const [key, patch] of Object.entries(normalized.slides as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) return invalidResult(fallbackSize, `slides 的页序号不合法：${key}`);
    const error = validateSlidePatch(patch, key);
    if (error) return invalidResult(fallbackSize, error);
  }

  return {
    status: 'ok',
    patch: normalized as unknown as LayoutPatch,
    message: null,
    writable: true,
  };
}

/** 稳定序列化：页序号按数字升序，末尾保留换行 */
export function serializeLayout(patch: LayoutPatch): string {
  const slides: Record<string, SlidePatch> = {};
  const keys = Object.keys(patch.slides)
    .filter((key) => /^\d+$/.test(key))
    .sort((a, b) => Number(a) - Number(b));
  for (const key of keys) {
    slides[key] = patch.slides[key];
  }
  return `${JSON.stringify(
    { version: patch.version, slideSize: patch.slideSize, slides },
    null,
    2,
  )}\n`;
}
