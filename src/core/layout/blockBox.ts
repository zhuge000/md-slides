/**
 * 冻结页面块坐标的纯逻辑：
 * 只把传入的块 ID 按实测位置固化为 boxes，其余块继续按 Markdown 流式排版；
 * 内容始终由 Markdown 块渲染，这里只维护几何覆盖。
 */
import type { BlockOverride, SlidePatch } from '@/core/model/types';
import { isVideoBlock, type HtmlLikeNode } from './videoBlocks';

/** 参与冻结判定的最小块信息（渲染层传 ParsedBlock，纯逻辑测试可传精简对象） */
export interface FloatableBlock {
  id: string;
  type: string;
  source?: string;
  node?: HtmlLikeNode;
}

/** 允许用户手动定位的块：图片/表格/公式/代码/引用/Mermaid/视频等浮动元素 */
const FLOATABLE_TYPES = new Set([
  'table',
  'mermaid',
  'blockquote',
  'code',
  'math',
  'image',
  'html',
]);

/**
 * 只有浮动元素可以拥有绝对坐标；标题、正文、列表等文字块始终按 Markdown 流式排版。
 * 旧版本「整页冻结」写进 layout.json 的文字块坐标在这里被忽略，刷新时再由 rebind 清理。
 */
export function isFloatableBlock(block: FloatableBlock): boolean {
  return FLOATABLE_TYPES.has(block.type) || isVideoBlock(block);
}

export interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function round(value: number): number {
  return Math.round(value);
}

function clampRect(rect: BoxRect, minSize: number): BoxRect {
  return {
    x: round(rect.x),
    y: round(rect.y),
    w: Math.max(minSize, round(rect.w)),
    h: Math.max(minSize, round(rect.h)),
  };
}

/**
 * 根据实测坐标生成整页 boxes，保留已有 box 上的 style / anim。
 * blockIds 限定当前页实际存在的块，未测到的块不写入，避免出现 0 尺寸框。
 * 坐标不设边界限制：画布外可任意临时停放，误拖可用「回到画布」或撤销恢复。
 */
export function buildFrozenBoxes(
  blockIds: string[],
  measured: Record<string, BoxRect>,
  existing?: Record<string, BlockOverride>,
): Record<string, BlockOverride> {
  // 只保留当前仍存在的块，清理 Markdown 修改后失效的孤儿坐标
  const currentIds = new Set(blockIds);
  const next: Record<string, BlockOverride> = {};
  for (const [id, box] of Object.entries(existing ?? {})) {
    if (currentIds.has(id)) next[id] = box;
  }
  for (const id of blockIds) {
    const rect = measured[id];
    if (!rect) continue;
    if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) continue;
    if (!Number.isFinite(rect.w) || !Number.isFinite(rect.h)) continue;
    const geometry = clampRect(rect, 8);
    const previous = existing?.[id];
    next[id] = { ...(previous ?? {}), ...geometry };
  }
  return next;
}

/** 坐标是否至少有一部分落在画布范围内（尺寸非法或完全在画布外视为失效坐标） */
export function isBoxInsideCanvas(
  box: { x: number; y: number; w: number; h: number },
  size: { w: number; h: number },
): boolean {
  if (!(box.w > 0) || !(box.h > 0)) return false;
  return box.x + box.w > 0 && box.y + box.h > 0 && box.x < size.w && box.y < size.h;
}

/**
 * 逐块解析冻结坐标：只有写了 box 且属于浮动元素的块按绝对坐标渲染，
 * 其余块（含旧版整页冻结留下的文字块坐标）保持 Markdown 流式排版，空行与顺序变化才能生效。
 * 画布外坐标是合法的临时停放位置（编辑预览显示、放映与导出按画布裁剪）。
 */
export function resolveFrozenBoxes(
  visibleBlocks: FloatableBlock[],
  patch: SlidePatch | undefined,
  canvasSize?: { w: number; h: number },
): Record<string, BlockOverride> | undefined {
  const boxes = patch?.mode === 'frozen' ? patch.boxes : undefined;
  if (!boxes || Object.keys(boxes).length === 0) return undefined;
  const floatable = new Set(visibleBlocks.filter(isFloatableBlock).map((block) => block.id));
  const resolved: Record<string, BlockOverride> = {};
  for (const [blockId, box] of Object.entries(boxes)) {
    if (!floatable.has(blockId)) continue;
    if (canvasSize && !(box.w > 0 && box.h > 0)) continue;
    resolved[blockId] = box;
  }
  return Object.keys(resolved).length > 0 ? resolved : undefined;
}

/** 更新单个块的冻结坐标（用于表格移动/缩放），保留该块的 style / anim */
export function updateBlockBox(
  patch: SlidePatch | undefined,
  blockId: string,
  rect: BoxRect,
  minSize = 12,
): SlidePatch {
  const existingBoxes = patch?.boxes ?? {};
  const previous = existingBoxes[blockId];
  const geometry = clampRect(rect, minSize);
  return {
    ...(patch ?? { mode: 'frozen' }),
    mode: 'frozen',
    boxes: {
      ...existingBoxes,
      [blockId]: { ...(previous ?? {}), ...geometry },
    },
  };
}
