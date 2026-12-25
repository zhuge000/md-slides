import { useEffect, useState } from 'react';
import mermaid from 'mermaid';
import { useI18n } from '@/i18n';

let initialized = false;
let seq = 0;

function ensureInitialized(): void {
  if (initialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'default',
    securityLevel: 'strict',
    fontFamily: 'inherit',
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

interface MermaidDiagramProps {
  code: string;
}

/** 用 Mermaid 把流程图源码渲染为 SVG，失败时显示错误信息 */
export function MermaidDiagram({ code }: MermaidDiagramProps) {
  const { t } = useI18n();
  const [svg, setSvg] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    ensureInitialized();
    const id = `mermaid-${Date.now()}-${(seq += 1)}`;

    mermaid
      .render(id, code)
      .then((result) => {
        if (cancelled) return;
        setSvg(normalizeMermaidSvg(result.svg));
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
  }, [code]);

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
