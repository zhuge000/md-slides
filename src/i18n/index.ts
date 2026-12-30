/**
 * 轻量自建 i18n：zh / en / ja 三语 JSON 字典，持久化到 localStorage。
 * 优先级：启动参数覆盖 > 用户手动选择 > 系统语言 > 中文兜底。
 */
import { useCallback, useSyncExternalStore } from 'react';
import { MESSAGES, type MessageKey } from './messages';

declare global {
  interface Window {
    __MD_SLIDES_LOCALE__?: string;
  }
}

export type Locale = 'zh' | 'en' | 'ja';
export type { MessageKey };

export interface LocaleOption {
  locale: Locale;
  label: string;
  htmlLang: string;
}

export const LOCALE_OPTIONS: LocaleOption[] = [
  { locale: 'zh', label: '中文', htmlLang: 'zh-CN' },
  { locale: 'en', label: 'English', htmlLang: 'en' },
  { locale: 'ja', label: '日本語', htmlLang: 'ja' },
];

const STORAGE_KEY = 'md-slides:locale';
const listeners = new Set<() => void>();

function isLocale(value: string | null | undefined): value is Locale {
  return value === 'zh' || value === 'en' || value === 'ja';
}

function normalizeLocale(value: string | null | undefined): Locale | null {
  if (!value) return null;
  const lower = value.toLowerCase().replace('_', '-');
  if (lower === 'zh' || lower.startsWith('zh-')) return 'zh';
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  return null;
}

export function resolveLocale(
  launch: string | null | undefined,
  stored: string | null | undefined,
  languages: readonly string[],
): Locale {
  const fromLaunch = normalizeLocale(launch);
  if (fromLaunch) return fromLaunch;
  if (isLocale(stored)) return stored;
  for (const lang of languages) {
    const matched = normalizeLocale(lang);
    if (matched) return matched;
  }
  return 'zh';
}

function detectLocale(): Locale {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // 忽略存储异常
  }
  const languages =
    typeof navigator !== 'undefined'
      ? navigator.languages?.length
        ? navigator.languages
        : [navigator.language]
      : [];
  return resolveLocale(
    typeof window !== 'undefined' ? window.__MD_SLIDES_LOCALE__ : null,
    stored,
    languages,
  );
}

let currentLocale: Locale = detectLocale();

function syncDocumentLang(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang =
      LOCALE_OPTIONS.find((option) => option.locale === locale)?.htmlLang ?? 'zh-CN';
    document.title = translate(locale, 'app.name');
  }
}
syncDocumentLang(currentLocale);

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(locale: Locale): void {
  if (locale === currentLocale) return;
  currentLocale = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // 忽略存储异常
  }
  syncDocumentLang(locale);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const messages = MESSAGES[locale];
  let text: string = messages[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

/** 非 React 场景（store / 服务）使用当前语言翻译 */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  return translate(currentLocale, key, vars);
}

export function useI18n() {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale);
  const translateForLocale = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) =>
      translate(locale, key, vars),
    [locale],
  );
  return { locale, t: translateForLocale, setLocale };
}
