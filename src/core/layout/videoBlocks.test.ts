import { describe, expect, it } from 'vitest';
import { parseDeck } from '@/core/markdown/parseDeck';
import { countVideoTags, getVideoSources, isVideoBlock } from './videoBlocks';

describe('isVideoBlock', () => {
  it('识别独占 html 块中的 video 标签', () => {
    expect(
      isVideoBlock({
        type: 'html',
        source: '<video src="demo_assets/video.mp4" controls width="480"></video>',
      }),
    ).toBe(true);
  });

  it('大小写与属性变化也能识别', () => {
    expect(isVideoBlock({ type: 'html', source: '<VIDEO controls>\n<source src="a.mp4" />\n</VIDEO>' })).toBe(true);
  });

  it('普通块与代码块里的标签文本不算视频块', () => {
    expect(isVideoBlock({ type: 'html', source: '<div class="note">hello</div>' })).toBe(false);
    expect(isVideoBlock({ type: 'code', source: '```html\n<video src="a.mp4"></video>\n```' })).toBe(false);
    expect(isVideoBlock({ type: 'image', source: '<videocam></videocam>' })).toBe(false);
  });

  it('能数出同一块里的多个 video 标签', () => {
    expect(countVideoTags({ type: 'paragraph', source: '<video src="a.mp4"></video>' })).toBe(1);
    expect(
      countVideoTags({
        type: 'html',
        source: '<video src="a.mp4"></video>\n<VIDEO src="b.mp4" controls></VIDEO>',
      }),
    ).toBe(2);
    expect(countVideoTags({ type: 'code', source: '<video src="a.mp4"></video>' })).toBe(0);
  });

  it('行内代码里提到的 <video> 标签不算视频块', () => {
    const deck = parseDeck('Markdown 支持写 `<video>` 标签。\n\n<video src="a.mp4" controls></video>\n');
    const [text, clip] = deck.slides[0].blocks;
    expect(isVideoBlock(text)).toBe(false);
    expect(isVideoBlock(clip)).toBe(true);
    expect(countVideoTags(clip)).toBe(1);
  });

  it('提取视频原始相对路径，忽略行内代码里的示例', () => {
    const deck = parseDeck(
      '写 `<video src="fake.mp4">` 只是示例。\n\n<video src="demo_assets/video.mp4" controls></video>\n',
    );
    const [text, clip] = deck.slides[0].blocks;
    expect(getVideoSources(text)).toEqual([]);
    expect(getVideoSources(clip)).toEqual(['demo_assets/video.mp4']);
    expect(
      getVideoSources({ type: 'html', source: '<video controls><source src="a.mp4"></video>' }),
    ).toEqual(['a.mp4']);
  });

  it('真实 demo 页中的 video 标签解析为可调整位置的 html 块', () => {
    const deck = parseDeck(
      ['---', '## 视频测试', '', '<video src="demo_assets/video.mp4" controls width="480"></video>'].join('\n'),
    );
    const last = deck.slides[deck.slides.length - 1];
    const videoBlocks = last.blocks.filter(isVideoBlock);
    expect(videoBlocks).toHaveLength(1);
    // remark 将独占一行的 <video> 归为 paragraph（行内 HTML），识别不能依赖块类型
    expect(videoBlocks[0].type).toBe('paragraph');
  });
});
