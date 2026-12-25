/**
 * 多语言文案：JSON 字典集中放在 locales/ 下，新增语言只需补一份同键 JSON。
 * 中文为基准键集合，其它语言在编译期校验键完整性。
 */
import zhJson from './locales/zh.json';
import enJson from './locales/en.json';
import jaJson from './locales/ja.json';

export type MessageKey = keyof typeof zhJson;

export const zh: Record<MessageKey, string> = zhJson;
export const en: Record<MessageKey, string> = enJson;
export const ja: Record<MessageKey, string> = jaJson;

export const MESSAGES: Record<'zh' | 'en' | 'ja', Record<MessageKey, string>> = {
  zh,
  en,
  ja,
};
