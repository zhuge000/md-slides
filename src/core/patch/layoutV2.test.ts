import { describe, expect, it } from 'vitest';
import { parseLayout } from './layout';

const size = { w: 1280, h: 720 };

function rawWithSlide(slide: unknown): string {
  return JSON.stringify({
    version: 1,
    slideSize: size,
    slides: { '0': slide },
  });
}

describe('layout 扩展字段校验', () => {
  it('保留合法 notes 与裁剪后的图片 crop', () => {
    const result = parseLayout(
      rawWithSlide({
        mode: 'frozen',
        notes: '开场提醒\n注意时间',
        elements: [
          {
            id: 'img_1',
            type: 'image',
            x: 10,
            y: 20,
            w: 300,
            h: 200,
            src: 'assets/a.png',
            z: 1,
            crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 },
          },
        ],
      }),
      size,
    );
    expect(result.status).toBe('ok');
    expect(result.patch.slides['0'].notes).toBe('开场提醒\n注意时间');
    const element = result.patch.slides['0'].elements?.[0];
    expect(element?.type === 'image' ? element.crop : null).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.6,
      h: 0.5,
    });
  });

  it('非法 notes 类型回退为空布局', () => {
    const result = parseLayout(rawWithSlide({ notes: 123 }), size);
    expect(result.status).toBe('invalid');
    expect(result.patch.slides).toEqual({});
  });

  it('越界的图片 crop 会被拒绝', () => {
    const result = parseLayout(
      rawWithSlide({
        elements: [
          {
            id: 'img_1',
            type: 'image',
            x: 0,
            y: 0,
            w: 100,
            h: 100,
            src: 'a.png',
            crop: { x: 0.8, y: 0, w: 0.5, h: 1 },
          },
        ],
      }),
      size,
    );
    expect(result.status).toBe('invalid');
  });

  it('裁剪区域宽高为 0 时拒绝', () => {
    const result = parseLayout(
      rawWithSlide({
        elements: [
          {
            id: 'img_1',
            type: 'image',
            x: 0,
            y: 0,
            w: 100,
            h: 100,
            src: 'a.png',
            crop: { x: 0, y: 0, w: 0, h: 1 },
          },
        ],
      }),
      size,
    );
    expect(result.status).toBe('invalid');
  });
});
