import { describe, expect, it } from 'vitest';
import type { ImageElement } from '../model/types';
import { cropToElementBox, getImageBaseBox, isFullCrop } from './imageCrop';

function image(overrides: Partial<ImageElement> = {}): ImageElement {
  return {
    id: 'img',
    type: 'image',
    x: 100,
    y: 80,
    w: 400,
    h: 300,
    src: 'a.png',
    z: 1,
    ...overrides,
  };
}

describe('imageCrop', () => {
  it('未裁切图片的基准框就是元素自身', () => {
    expect(getImageBaseBox(image())).toEqual({ x: 100, y: 80, w: 400, h: 300 });
  });

  it('裁切后按裁切区域缩为实际大小，且能反推原始框', () => {
    const base = { x: 100, y: 80, w: 400, h: 300 };
    const crop = { x: 0.25, y: 0.2, w: 0.5, h: 0.6 };
    const box = cropToElementBox(base, crop);
    expect(box).toEqual({ x: 200, y: 140, w: 200, h: 180 });
    expect(isFullCrop(crop)).toBe(false);
    expect(getImageBaseBox(image({ ...box, crop }))).toEqual(base);
  });

  it('全图裁切视为未裁切', () => {
    expect(isFullCrop({ x: 0, y: 0, w: 1, h: 1 })).toBe(true);
  });
});
