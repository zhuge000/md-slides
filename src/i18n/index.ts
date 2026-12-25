/**
 * 轻量自建 i18n：zh / en / ja 三语 JSON 字典，持久化到 localStorage。
 * 中文为默认语言；未在 Tauri/浏览器 localStorage 可用时回退中文。
 */
import { useCallback, useSyncExternalStore } from 'react';
import { MESSAGES, type MessageKey } from './messages';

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

function isLocale(value: string | null): value is Locale {
  return value === 'zh' || value === 'en' || value === 'ja';
}

function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // 忽略存储异常
  }
  return 'zh';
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
