import type { ImageCrop, ImageElement } from '../model/types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_CROP: ImageCrop = { x: 0, y: 0, w: 1, h: 1 };

export function isFullCrop(crop: ImageCrop): boolean {
  return crop.x <= 0.0001 && crop.y <= 0.0001 && crop.w >= 0.9999 && crop.h >= 0.9999;
}

/**
 * 图片元素 x/y/w/h 始终表示当前可见（裁切后）区域。
 * 根据 crop 反推裁切前的完整图片展示框，用于再次裁切、恢复原图与裁切预览。
 */
export function getImageBaseBox(element: ImageElement): Rect {
  const crop = element.crop;
  if (!crop || isFullCrop(crop)) {
    return { x: element.x, y: element.y, w: element.w, h: element.h };
  }
  const baseW = element.w / crop.w;
  const baseH = element.h / crop.h;
  return {
    x: element.x - crop.x * baseW,
    y: element.y - crop.y * baseH,
    w: baseW,
    h: baseH,
  };
}

/** 根据完整图片展示框和归一化裁切区域计算裁切后元素应占的几何尺寸（保持原始像素比例，不拉伸） */
export function cropToElementBox(base: Rect, crop: ImageCrop): Rect {
  return {
    x: base.x + crop.x * base.w,
    y: base.y + crop.y * base.h,
    w: base.w * crop.w,
    h: base.h * crop.h,
  };
}
