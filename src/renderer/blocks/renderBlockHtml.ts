/**
 * 把单个 Markdown 块片段渲染成 HTML 字符串。
 * 由 BlockView 注入到页面舞台；不依赖 React 状态。
 */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import rehypeStringify from 'rehype-stringify';
import { decodeAssetUriPath } from '@/core/paths';

export interface RenderBlockOptions {
  /** 将图片相对路径转换为可加载地址（如 Tauri asset 协议） */
  resolveImageSrc?: (src: string) => string;
  /** 需要从该块中隐藏的图片序号（按渲染出的 img 顺序，从 0 开始） */
  hiddenImageOrdinals?: number[];
}

interface HastNode {
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function rewriteAssets(
  node: HastNode,
  resolve: ((src: string) => string) | undefined,
  hidden: Set<number>,
  counter: { index: number },
): void {
  const properties = node.properties ?? {};
  if (node.tagName === 'img') {
    const imageIndex = counter.index;
    counter.index += 1;
    if (resolve && typeof properties.src === 'string') {
      properties.src = resolve(decodeAssetUriPath(properties.src));
    }
    if (hidden.has(imageIndex)) {
      const existing = Array.isArray(properties.className)
        ? (properties.className as unknown[]).map(String)
        : typeof properties.className === 'string'
          ? properties.className.split(/\s+/)
          : [];
      properties.className = Array.from(new Set([...existing, 'md-image-hidden']));
    }
    node.properties = properties;
  } else if (node.tagName === 'video' || node.tagName === 'source' || node.tagName === 'track') {
    // 原始 HTML 音视频标签的相对地址同样需要转成项目资源地址
    if (resolve && typeof properties.src === 'string') {
      properties.src = resolve(decodeAssetUriPath(properties.src));
    }
    if (node.tagName === 'video') {
      // 预览保持真实可播放的 <video>，不抽帧生成 poster；缺少 controls 时补上以便直接播放
      if (properties.controls === undefined) properties.controls = true;
      if (resolve && typeof properties.poster === 'string') {
        properties.poster = resolve(decodeAssetUriPath(properties.poster));
      }
    }
    node.properties = properties;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) rewriteAssets(child, resolve, hidden, counter);
  }
}

/** rehype 插件：渲染前重写图片/音视频地址并隐藏已转为自由元素的图片 */
function rehypeRewriteAssets(
  resolve: ((src: string) => string) | undefined,
  hiddenOrdinals: number[],
) {
  const hidden = new Set(hiddenOrdinals);
  return (tree: unknown) => {
    const counter = { index: 0 };
    rewriteAssets(tree as HastNode, resolve, hidden, counter);
  };
}

function createProcessor(
  resolveImageSrc?: (src: string) => string,
  hiddenImageOrdinals?: number[],
) {
  let pipeline = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw);
  return pipeline
    .use(rehypeRewriteAssets, resolveImageSrc, hiddenImageOrdinals ?? [])
    .use(rehypeKatex)
    .use(rehypeHighlight)
    .use(rehypeStringify, { allowDangerousHtml: true });
}

const baseProcessor = createProcessor();
const hiddenProcessorCache = new Map<string, ReturnType<typeof createProcessor>>();
const resolveProcessorCache = new WeakMap<
  (src: string) => string,
  ReturnType<typeof createProcessor>
>();

function getProcessor(
  resolve: ((src: string) => string) | undefined,
  hidden: number[] | undefined,
): ReturnType<typeof createProcessor> {
  if (!resolve && (!hidden || hidden.length === 0)) return baseProcessor;
  const hiddenKey = hidden && hidden.length > 0 ? [...hidden].sort((a, b) => a - b).join(',') : '';
  if (!resolve) {
    let processor = hiddenProcessorCache.get(hiddenKey);
    if (!processor) {
      processor = createProcessor(undefined, hidden);
      hiddenProcessorCache.set(hiddenKey, processor);
    }
    return processor;
  }
  if (!hiddenKey) {
    let processor = resolveProcessorCache.get(resolve);
    if (!processor) {
      processor = createProcessor(resolve, undefined);
      resolveProcessorCache.set(resolve, processor);
    }
    return processor;
  }
  const key = `${hiddenKey}|${resolve.toString()}`;
  let processor = hiddenProcessorCache.get(key);
  if (!processor) {
    processor = createProcessor(resolve, hidden);
    hiddenProcessorCache.set(key, processor);
  }
  return processor;
}

export function renderBlockToHtml(source: string, options?: RenderBlockOptions): string {
  const resolve = options?.resolveImageSrc;
  const hidden = options?.hiddenImageOrdinals;
  return String(getProcessor(resolve, hidden).processSync(source));
}
