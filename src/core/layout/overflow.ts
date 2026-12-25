/**
 * 页面溢出适配纯逻辑：
 * 内容超出逻辑画布时做有限度等比缩放（默认最小 80%，不无限缩小）；
 * 缩到下限仍放不下则标记 clipped，由界面/导出给出拆分或精简提示。
 */

export const MIN_OVERFLOW_SCALE = 0.8;

export interface OverflowFit {
  /** 实际应用的缩放比例（1 表示不缩放，范围 [minScale, 1]） */
  scale: number;
  /** 未施加下限前的理论缩放比例 */
  rawScale: number;
  /** 内容是否超出页面（含已被自动缩放解决的情况） */
  overflowing: boolean;
  /** 缩放到最小比例后仍超出页面 */
  clipped: boolean;
  /** 供界面显示的百分比整数 */
  percent: number;
}

export const NO_OVERFLOW_FIT: OverflowFit = {
  scale: 1,
  rawScale: 1,
  overflowing: false,
  clipped: false,
  percent: 100,
};

export function sameOverflowFit(a: OverflowFit, b: OverflowFit): boolean {
  return (
    a.scale === b.scale &&
    a.rawScale === b.rawScale &&
    a.overflowing === b.overflowing &&
    a.clipped === b.clipped &&
    a.percent === b.percent
  );
}

/**
 * @param availableW 可用逻辑宽度
 * @param availableH 可用逻辑高度
 * @param contentW 内容自然宽度（含溢出）
 * @param contentH 内容自然高度（含溢出）
 * @param minScale 允许的最小缩放比例
 */
export function computeOverflowFit(
  availableW: number,
  availableH: number,
  contentW: number,
  contentH: number,
  minScale = MIN_OVERFLOW_SCALE,
): OverflowFit {
  if (availableW <= 0 || availableH <= 0) return NO_OVERFLOW_FIT;
  const safeMin = Math.max(0.1, Math.min(1, minScale));
  const widthOverflow = contentW - availableW > 1;
  const heightOverflow = contentH - availableH > 1;
  if (!widthOverflow && !heightOverflow) return NO_OVERFLOW_FIT;

  const ratioW = widthOverflow ? availableW / contentW : 1;
  const ratioH = heightOverflow ? availableH / contentH : 1;
  const rawScale = Math.min(1, ratioW, ratioH);
  // 向下取整到 1% 避免出现 99% 这种无意义缩放，也让界面百分比稳定
  const floored = Math.floor(rawScale * 100) / 100;
  const scale = Math.max(safeMin, Math.min(1, floored || safeMin));
  const clipped = scale > rawScale + 1e-9;
  return {
    scale,
    rawScale,
    overflowing: true,
    clipped,
    percent: Math.round(scale * 100),
  };
}
