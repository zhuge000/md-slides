/**
 * 演示主题与字体：通过 CSS 变量统一作用于预览、放映与导出快照采集。
 * frontmatter 中通过 `theme` / `font` 字段引用这里的 id。
 */
import type { CSSProperties } from 'react';

export interface DeckTheme {
  id: string;
  nameZh: string;
  nameEn: string;
  colors: {
    bg: string;
    fg: string;
    heading: string;
    accent: string;
    muted: string;
    border: string;
    tableHeadBg: string;
    codeBg: string;
    codeBorder: string;
    inlineCodeBg: string;
    inlineCodeFg: string;
    quoteBg: string;
    quoteBorder: string;
    quoteFg: string;
  };
}

export interface DeckFont {
  id: string;
  nameZh: string;
  nameEn: string;
  stack: string;
}

export const DECK_THEMES: DeckTheme[] = [
  {
    id: 'default',
    nameZh: '经典白',
    nameEn: 'Classic White',
    colors: {
      bg: '#ffffff',
      fg: '#1f2937',
      heading: '#111827',
      accent: '#2563eb',
      muted: '#9ca3af',
      border: '#d1d5db',
      tableHeadBg: '#f3f4f6',
      codeBg: '#f6f8fa',
      codeBorder: '#e5e7eb',
      inlineCodeBg: '#eef2ff',
      inlineCodeFg: '#1e3a8a',
      quoteBg: '#f8fafc',
      quoteBorder: '#cbd5e1',
      quoteFg: '#475569',
    },
  },
  {
    id: 'dark',
    nameZh: '深邃夜',
    nameEn: 'Midnight',
    colors: {
      bg: '#0f172a',
      fg: '#e2e8f0',
      heading: '#f8fafc',
      accent: '#60a5fa',
      muted: '#94a3b8',
      border: '#334155',
      tableHeadBg: '#1e293b',
      codeBg: '#111827',
      codeBorder: '#334155',
      inlineCodeBg: '#1e3a8a',
      inlineCodeFg: '#dbeafe',
      quoteBg: '#1e293b',
      quoteBorder: '#475569',
      quoteFg: '#cbd5e1',
    },
  },
  {
    id: 'ocean',
    nameZh: '海风蓝',
    nameEn: 'Ocean Blue',
    colors: {
      bg: '#f0f9ff',
      fg: '#0f172a',
      heading: '#075985',
      accent: '#0284c7',
      muted: '#64748b',
      border: '#bae6fd',
      tableHeadBg: '#e0f2fe',
      codeBg: '#e0f2fe',
      codeBorder: '#bae6fd',
      inlineCodeBg: '#bae6fd',
      inlineCodeFg: '#075985',
      quoteBg: '#e0f2fe',
      quoteBorder: '#7dd3fc',
      quoteFg: '#0c4a6e',
    },
  },
  {
    id: 'warm',
    nameZh: '暖阳橙',
    nameEn: 'Warm Amber',
    colors: {
      bg: '#fffbeb',
      fg: '#422006',
      heading: '#78350f',
      accent: '#d97706',
      muted: '#a16207',
      border: '#fde68a',
      tableHeadBg: '#fef3c7',
      codeBg: '#fef3c7',
      codeBorder: '#fde68a',
      inlineCodeBg: '#fde68a',
      inlineCodeFg: '#78350f',
      quoteBg: '#fef3c7',
      quoteBorder: '#fbbf24',
      quoteFg: '#713f12',
    },
  },
  {
    id: 'forest',
    nameZh: '森系绿',
    nameEn: 'Forest Green',
    colors: {
      bg: '#f0fdf4',
      fg: '#14532d',
      heading: '#166534',
      accent: '#16a34a',
      muted: '#4d7c0f',
      border: '#bbf7d0',
      tableHeadBg: '#dcfce7',
      codeBg: '#dcfce7',
      codeBorder: '#bbf7d0',
      inlineCodeBg: '#bbf7d0',
      inlineCodeFg: '#166534',
      quoteBg: '#dcfce7',
      quoteBorder: '#86efac',
      quoteFg: '#14532d',
    },
  },
  {
    id: 'minimal',
    nameZh: '极简灰',
    nameEn: 'Minimal Gray',
    colors: {
      bg: '#fafafa',
      fg: '#262626',
      heading: '#111111',
      accent: '#525252',
      muted: '#737373',
      border: '#d4d4d4',
      tableHeadBg: '#f0f0f0',
      codeBg: '#f0f0f0',
      codeBorder: '#d4d4d4',
      inlineCodeBg: '#e5e5e5',
      inlineCodeFg: '#262626',
      quoteBg: '#f0f0f0',
      quoteBorder: '#a3a3a3',
      quoteFg: '#404040',
    },
  },
];

export const DECK_FONTS: DeckFont[] = [
  {
    id: 'sans',
    nameZh: '无衬线（默认）',
    nameEn: 'Sans-serif (default)',
    stack: "'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif",
  },
  {
    id: 'serif',
    nameZh: '衬线 / 宋体',
    nameEn: 'Serif / Songti',
    stack: "'SimSun', 'Songti SC', 'Noto Serif SC', Georgia, serif",
  },
  {
    id: 'rounded',
    nameZh: '圆体',
    nameEn: 'Rounded',
    stack: "'YouYuan', 'Yuanti SC', 'Microsoft YaHei', system-ui, sans-serif",
  },
  {
    id: 'mono',
    nameZh: '等宽',
    nameEn: 'Monospace',
    stack: "'Consolas', 'SF Mono', Menlo, monospace",
  },
];

export const DEFAULT_THEME_ID = 'default';
export const DEFAULT_FONT_ID = 'sans';

export function resolveDeckTheme(id: string | undefined): DeckTheme {
  return DECK_THEMES.find((theme) => theme.id === id) ?? DECK_THEMES[0];
}

export function resolveDeckFont(id: string | undefined): DeckFont {
  return DECK_FONTS.find((font) => font.id === id) ?? DECK_FONTS[0];
}

const LAST_THEME_KEY = 'md-slides:last-deck-theme';
const LAST_FONT_KEY = 'md-slides:last-deck-font';

/** 记住最近一次使用的主题与字体，供导入 PPTX / 新建文稿沿用 */
export function rememberDeckStyle(theme: string, font: string): void {
  try {
    localStorage.setItem(LAST_THEME_KEY, theme);
    localStorage.setItem(LAST_FONT_KEY, font);
  } catch {
    // 存储不可用时不影响正常编辑
  }
}

export function getRememberedDeckStyle(): { theme?: string; font?: string } {
  try {
    return {
      theme: localStorage.getItem(LAST_THEME_KEY) ?? undefined,
      font: localStorage.getItem(LAST_FONT_KEY) ?? undefined,
    };
  } catch {
    return {};
  }
}

/** 生成挂载在 .stage-canvas 上的主题 CSS 变量 */
export function deckThemeStyle(themeId?: string, fontId?: string): CSSProperties {
  const theme = resolveDeckTheme(themeId);
  const font = resolveDeckFont(fontId);
  const vars: Record<string, string> = {
    '--deck-bg': theme.colors.bg,
    '--deck-fg': theme.colors.fg,
    '--deck-heading': theme.colors.heading,
    '--deck-accent': theme.colors.accent,
    '--deck-muted': theme.colors.muted,
    '--deck-border': theme.colors.border,
    '--deck-table-head-bg': theme.colors.tableHeadBg,
    '--deck-code-bg': theme.colors.codeBg,
    '--deck-code-border': theme.colors.codeBorder,
    '--deck-inline-code-bg': theme.colors.inlineCodeBg,
    '--deck-inline-code-fg': theme.colors.inlineCodeFg,
    '--deck-quote-bg': theme.colors.quoteBg,
    '--deck-quote-border': theme.colors.quoteBorder,
    '--deck-quote-fg': theme.colors.quoteFg,
    '--deck-font': font.stack,
  };
  return vars as CSSProperties;
}
