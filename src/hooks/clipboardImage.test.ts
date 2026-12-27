import { describe, expect, it } from 'vitest';
import { classifyMediaFile } from './clipboardImage';

describe('classifyMediaFile', () => {
  it('按 MIME 识别图片与视频', () => {
    expect(classifyMediaFile(new File(['x'], 'a.png', { type: 'image/png' }))).toBe('image');
    expect(classifyMediaFile(new File(['x'], 'a.mp4', { type: 'video/mp4' }))).toBe('video');
    expect(classifyMediaFile(new File(['x'], 'a.webm', { type: 'video/webm' }))).toBe('video');
  });

  it('资源管理器复制文件时 MIME 为空，按扩展名识别', () => {
    expect(classifyMediaFile(new File(['x'], 'clip.MP4', { type: '' }))).toBe('video');
    expect(classifyMediaFile(new File(['x'], 'clip.mov', { type: '' }))).toBe('video');
    expect(classifyMediaFile(new File(['x'], 'shot.JPEG', { type: '' }))).toBe('image');
  });

  it('忽略非图片/视频文件', () => {
    expect(classifyMediaFile(new File(['x'], 'notes.txt', { type: 'text/plain' }))).toBeNull();
    expect(classifyMediaFile(new File(['x'], 'setup.exe', { type: '' }))).toBeNull();
  });
});
