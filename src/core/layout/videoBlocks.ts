/**
 * 识别内容来自 Markdown 原始 HTML 的视频块。
 * 视频不是 layout 自由元素，位置复用冻结 boxes 机制保存。
 */

export interface HtmlLikeNode {
  type?: string;
  value?: string;
  children?: HtmlLikeNode[];
}

export interface VideoBlockCandidate extends HtmlLikeNode {
  type: string;
  source?: string;
  node?: HtmlLikeNode;
}

const VIDEO_TAG = /<video\b/i;
const VIDEO_TAGS = /<video\b/gi;
const TAG_SRC = /\b(?:video|source)\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;

/** 按 mdast 节点统计真实的 <video> 开放标签，行内代码里的字面量不算 */
function countHtmlVideoNodes(node: HtmlLikeNode | undefined): number {
  if (!node) return 0;
  let count = node.type === 'html' && VIDEO_TAG.test(node.value?.trimStart() ?? '') ? 1 : 0;
  for (const child of node.children ?? []) count += countHtmlVideoNodes(child);
  return count;
}

/**
 * 块内 <video> 标签个数；同一段落里的多个视频只能作为一个块整体移动。
 * 优先用 mdast 节点（与渲染路径一致），没有节点时退化为去掉行内代码后的源文本匹配。
 */
export function countVideoTags(block: VideoBlockCandidate): number {
  if (block.type === 'code') return 0;
  if (block.node) return countHtmlVideoNodes(block.node);
  return (((block.source ?? '').replace(/`[^`]*`/g, '').match(VIDEO_TAGS)) ?? []).length;
}

/** 块是否为含 <video> 标签的块（remark 通常归为 paragraph 行内 HTML） */
export function isVideoBlock(block: VideoBlockCandidate): boolean {
  return countVideoTags(block) > 0;
}

/** 提取块内视频的原始相对路径，供导出时读取文件（DOM 上的 src 已被重写为 asset://） */
export function getVideoSources(block: VideoBlockCandidate): string[] {
  if (!isVideoBlock(block)) return [];
  const parts: string[] = [];
  const collect = (node: HtmlLikeNode | undefined): void => {
    if (!node) return;
    if (node.type === 'html' && typeof node.value === 'string') parts.push(node.value);
    for (const child of node.children ?? []) collect(child);
  };
  collect(block.node);
  const text = parts.length > 0 ? parts.join('\n') : (block.source ?? '').replace(/`[^`]*`/g, '');
  return Array.from(text.matchAll(TAG_SRC), (match) => match[1]);
}
