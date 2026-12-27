import { useEffect, useState } from 'react';
import mermaid from 'mermaid';
import { useI18n } from '@/i18n';
import { getDisplaySettings, slideFontScale, useDisplaySettings } from '@/features/editor/displaySettings';

let initialized = false;
let seq = 0;

/**
 * Mermaid 13 用 Canvas `ctx.measureText` 预估节点文字宽度来排版和换行。
 * 若设成 `inherit`，`ctx.font = "400 16px inherit"` 是无效 CSS 字体简写，
 * Canvas 会退回默认小字号，实测宽度明显小于 SVG 实际渲染宽度，
 * 于是出现「文字超出方框」；这里使用与应用正文一致的显式字体栈，
 * 保证测量字体与 SVG 根节点的 font-family 完全一致。
 */
export const MERMAID_FONT_FAMILY =
  "'Microsoft YaHei', 'PingFang SC', system-ui, -apple-system, 'Segoe UI', sans-serif";
/** MD 自动预览中的 Mermaid 基准字号（与编辑器默认正文字号一致） */
export const MERMAID_LIVE_BASE_FONT_SIZE = 14;
/** 幻灯片预览中的 Mermaid 基准字号（与幻灯片正文 22px 一致） */
export const MERMAID_SLIDE_BASE_FONT_SIZE = 22;

/** 按编辑器字号按钮的倍率动态计算 Mermaid 字号 */
export function getMermaidFontSize(
  surface: 'editor' | 'slide',
  editorFontSize = getDisplaySettings().fontSize,
): number {
  const base = surface === 'editor' ? MERMAID_LIVE_BASE_FONT_SIZE : MERMAID_SLIDE_BASE_FONT_SIZE;
  return Math.round(base * slideFontScale(editorFontSize) * 10) / 10;
}

function ensureInitialized(): void {
  if (initialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'default',
    securityLevel: 'strict',
    fontFamily: MERMAID_FONT_FAMILY,
  });
  initialized = true;
}

/**
 * Mermaid 默认输出 width="100%" + max-width，放进收缩容器时会退化成默认 300px，
 * 这里按 viewBox 还原自然像素宽高，让流程图保持原有大小并可被外层缩放到指定尺寸。
 */
export function normalizeMermaidSvg(svg: string): string {
  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1];
  if (!viewBox) return svg;
  const parts = viewBox.trim().split(/[\s,]+/).map(Number);
  if (parts.length < 4 || !(parts[2] > 0) || !(parts[3] > 0)) return svg;
  const [, , width, height] = parts;
  return svg.replace(/<svg\b([^>]*)>/, (_all, rawAttrs: string) => {
    let attrs = rawAttrs;
    attrs = /\bwidth="[^"]*"/.test(attrs)
      ? attrs.replace(/\bwidth="[^"]*"/, `width="${width}"`)
      : `${attrs} width="${width}"`;
    attrs = /\bheight="[^"]*"/.test(attrs)
      ? attrs.replace(/\bheight="[^"]*"/, `height="${height}"`)
      : `${attrs} height="${height}"`;
    attrs = attrs.replace(/\bstyle="([^"]*)"/, (_match, style: string) => {
      const cleaned = style.replace(/max-width\s*:[^;]+;?/g, '');
      return `style="${cleaned.trim()}"`;
    });
    return `<svg${attrs}>`;
  });
}

/** 把 Mermaid 源码渲染为规范化 SVG，供 React 与编辑器自动预览共用 */
export async function renderMermaidAsSvg(
  code: string,
  fontSize = getMermaidFontSize('slide'),
): Promise<string> {
  ensureInitialized();
  const id = `mermaid-${Date.now()}-${(seq += 1)}`;
  // 逐次渲染传入字号，避免全局 initialize 写死字号；Mermaid 13 的每次 render 都有独立配置快照
  const result = await mermaid.render(id, code, {
    config: { themeVariables: { fontSize: `${fontSize}px` } },
  });
  return normalizeMermaidSvg(result.svg);
}

interface MermaidDiagramProps {
  code: string;
}

/** 用 Mermaid 把流程图源码渲染为 SVG，失败时显示错误信息 */
export function MermaidDiagram({ code }: MermaidDiagramProps) {
  const { t } = useI18n();
  const displaySettings = useDisplaySettings();
  const [svg, setSvg] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fontSize = getMermaidFontSize('slide', displaySettings.fontSize);

    renderMermaidAsSvg(code, fontSize)
      .then((nextSvg) => {
        if (cancelled) return;
        setSvg(nextSvg);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSvg('');
        setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [code, displaySettings.fontSize]);

  if (error) {
    return (
      <pre className="mermaid-error">{t('mermaid.failed', { error })}</pre>
    );
  }
  if (!svg) {
    return <div className="mermaid-loading">{t('mermaid.loading')}</div>;
  }
  return <div className="mermaid-diagram" dangerouslySetInnerHTML={{ __html: svg }} />;
}
