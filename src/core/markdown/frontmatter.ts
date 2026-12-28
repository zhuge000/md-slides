/**
 * Markdown 文稿头（frontmatter）拆分与元信息更新。
 * 与 parseDeck 的 frontmatter 规则保持一致：文件最顶部的 `---` 包裹 YAML。
 */
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface FrontmatterSplit {
  /** 含起止 `---` 的完整头部文本；没有头部时为 null */
  frontmatter: string | null;
  /** 头部之后的正文 */
  body: string;
}

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function splitFrontmatter(markdown: string): FrontmatterSplit {
  const match = markdown.match(FRONTMATTER_RE);
  if (!match) return { frontmatter: null, body: markdown };
  return { frontmatter: match[0], body: markdown.slice(match[0].length) };
}

/** 读取 frontmatter 的键值数据；解析失败或不存在时返回空对象 */
export function readFrontmatterData(markdown: string): Record<string, unknown> {
  const { frontmatter } = splitFrontmatter(markdown);
  if (!frontmatter) return {};
  const inner = frontmatter
    .replace(/^---[ \t]*\r?\n/, '')
    .replace(/\r?\n---[ \t]*(?:\r?\n)?$/, '');
  try {
    const data = parseYaml(inner);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return data as Record<string, unknown>;
  } catch {
    return {};
  }
}

export type DeckMetaUpdates = Partial<{
  title: string;
  theme: string;
  aspect: '16:9' | '4:3';
  font: string;
  slideNumber: boolean;
  hiddenSlides: number[];
}>;

/** 更新 frontmatter 中的文稿元信息；值为 null/undefined 的键会被移除。正文保持不变 */
export function updateDeckMeta(
  markdown: string,
  updates: Record<string, string | boolean | number[] | null | undefined>,
): string {
  const { body } = splitFrontmatter(markdown);
  const data: Record<string, unknown> = { ...readFrontmatterData(markdown) };
  for (const [key, value] of Object.entries(updates)) {
    if (value === null || value === undefined) delete data[key];
    else if (typeof value === 'string' && value.trim() === '' && key === 'title') delete data[key];
    else data[key] = value;
  }
  const cleanBody = body.replace(/^\r?\n+/, '');
  if (Object.keys(data).length === 0) return cleanBody;
  const yamlText = stringifyYaml(data, { lineWidth: 0 }).trimEnd();
  const doc = `---\n${yamlText}\n---`;
  return cleanBody ? `${doc}\n${cleanBody}` : `${doc}\n`;
}

/** 更新 frontmatter 中的隐藏页（1-based 页码）；空数组表示不隐藏任何页 */
export function updateHiddenSlides(markdown: string, pages: number[]): string {
  const sorted = Array.from(
    new Set(pages.filter((page) => Number.isInteger(page) && page >= 1)),
  ).sort((a, b) => a - b);
  return updateDeckMeta(markdown, { hiddenSlides: sorted.length > 0 ? sorted : null });
}

/** 新建演示文稿的初始 Markdown（含元信息与一页示例内容） */
export function createDeckMarkdown(options: {
  title?: string;
  aspect?: '16:9' | '4:3';
  theme?: string;
  font?: string;
}): string {
  const title = options.title?.trim() || '未命名演示';
  const header = updateDeckMeta('', {
    title,
    theme: options.theme ?? 'default',
    aspect: options.aspect ?? '16:9',
    font: options.font ?? 'sans',
  });
  const body = `# 演示章节\n\n## ${title}\n\n- 在这里输入要点\n- 用 \`---\` 分隔页面\n\n---\n\n## 第二页\n\n- 一级标题 \`#\` 划分章节，二级标题 \`##\` 作为页面标题\n`;
  return `${header.trimEnd()}\n\n${body}`;
}
