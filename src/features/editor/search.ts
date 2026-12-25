/**
 * Markdown 编辑器的全文查找与替换纯函数。
 */

export interface SearchMatch {
  from: number;
  to: number;
}

export interface SearchOptions {
  caseSensitive?: boolean;
  limit?: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findMatches(doc: string, query: string, options: SearchOptions = {}): SearchMatch[] {
  if (!query) return [];
  const limit = options.limit ?? 1000;
  const flags = options.caseSensitive ? 'g' : 'gi';
  const regex = new RegExp(escapeRegExp(query), flags);
  const matches: SearchMatch[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(doc)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    matches.push({ from: match.index, to: match.index + match[0].length });
    if (matches.length >= limit) break;
  }
  return matches;
}

export function replaceAllText(
  doc: string,
  query: string,
  replacement: string,
  options: SearchOptions = {},
): { text: string; count: number } {
  const matches = findMatches(doc, query, options);
  if (matches.length === 0) return { text: doc, count: 0 };
  let result = '';
  let cursor = 0;
  for (const match of matches) {
    result += doc.slice(cursor, match.from) + replacement;
    cursor = match.to;
  }
  result += doc.slice(cursor);
  return { text: result, count: matches.length };
}
