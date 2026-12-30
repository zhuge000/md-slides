/** OOXML 解析与 Markdown 生成的共用小工具 */
import type JSZip from 'jszip';

export interface Relation {
  target: string;
  external: boolean;
}

export function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_all, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_all, code) => String.fromCharCode(parseInt(code, 16)));
}

export function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match ? decodeXml(match[1]) : null;
}

/** 转义行首会触发块级语法的字符，并避免单独一行 --- 变成分页线 */
export function escapeMarkdownText(line: string): string {
  const escaped = line.replace(/^(\s*)(#{1,6}\s|>|[-*+]\s|\d+\.\s|<)/, '$1\\$2');
  return /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(escaped)
    ? escaped.replace(/^(\s*)([-*_])/, '$1\\$2')
    : escaped;
}

export function tableToMarkdown(rows: string[][]): string {
  if (rows.length === 0) return '';
  const colCount = Math.max(1, ...rows.map((row) => row.length));
  const normalize = (row: string[]) => {
    const cells = Array.from({ length: colCount }, (_, index) => {
      const value = (row[index] ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
      return value || ' ';
    });
    return `| ${cells.join(' | ')} |`;
  };
  return [
    normalize(rows[0]),
    `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`,
    ...rows.slice(1).map(normalize),
  ].join('\n');
}

export function resolveRelationPath(baseDir: string, target: string): string {
  const parts = `${baseDir}/${target}`.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

export async function parseRelations(
  zip: JSZip,
  relsPath: string,
  baseDir: string,
): Promise<Map<string, Relation>> {
  const map = new Map<string, Relation>();
  const xml = await zip.file(relsPath)?.async('string');
  if (!xml) return map;
  for (const match of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(match[0], 'Id');
    const target = attr(match[0], 'Target');
    if (!id || !target) continue;
    const external = attr(match[0], 'TargetMode') === 'External';
    map.set(id, {
      target:
        external || target.startsWith('/')
          ? target.replace(/^\/+/, '')
          : resolveRelationPath(baseDir, target),
      external,
    });
  }
  return map;
}
