import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import type { ParsedBlock } from '@/core/markdown/parseDeck';
import { MermaidDiagram } from './MermaidDiagram';
import { renderBlockToHtml } from './renderBlockHtml';

interface BlockViewProps {
  block: ParsedBlock;
  /** 图片相对路径解析器（打开项目后由上层注入） */
  resolveImageSrc?: (src: string) => string;
  /** 需要隐藏的图片序号（已转为自由图片元素的 Markdown 图片） */
  hiddenImageOrdinals?: number[];
  /** 放映动效类名与样式（作用于块根节点） */
  animClassName?: string;
  animStyle?: CSSProperties;
  /** Markdown 中的空行转换成的额外上间距（仅流式排版生效，冻结块按坐标渲染） */
  spacing?: number;
}

/** 单个 Markdown 内容块的渲染：Mermaid 走 React 组件，其余转成 HTML */
export function BlockView({
  block,
  resolveImageSrc,
  hiddenImageOrdinals,
  animClassName,
  animStyle,
  spacing,
}: BlockViewProps) {
  const rootStyle: CSSProperties | undefined =
    spacing || animStyle ? { ...animStyle, ...(spacing ? { marginTop: spacing } : {}) } : undefined;
  const hiddenKey = hiddenImageOrdinals?.join(',') ?? '';
  const html = useMemo(
    () =>
      block.type === 'mermaid'
        ? ''
        : renderBlockToHtml(block.source, { resolveImageSrc, hiddenImageOrdinals }),
    // hiddenKey 代表 hiddenImageOrdinals 的内容
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [block.type, block.source, resolveImageSrc, hiddenKey],
  );

  if (block.type === 'mermaid') {
    return (
      <div
        className={['slide-block', 'block-mermaid', animClassName ?? ''].filter(Boolean).join(' ')}
        data-block-id={block.id}
        style={rootStyle}
      >
        <MermaidDiagram code={block.code ?? ''} />
      </div>
    );
  }

  return (
    <div
      className={[
        'slide-block',
        `block-${block.type}`,
        animClassName ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-block-id={block.id}
      style={rootStyle}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
