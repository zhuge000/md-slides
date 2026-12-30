/** PDF 文本项 → Markdown 的排版还原（纯函数，可独立测试） */
import { escapeMarkdownText, tableToMarkdown } from '@/core/import/xml';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  size: number;
}

interface PdfLine {
  y: number;
  size: number;
  items: PdfTextItem[];
  text: string;
  cells: string[];
}

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/;

function isCjk(char: string | undefined): boolean {
  return Boolean(char && CJK_RE.test(char));
}

function splitCells(items: PdfTextItem[]): string[] {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const cells: string[] = [];
  let current = '';
  let endX = 0;
  for (const item of sorted) {
    const threshold = Math.max(14, item.size * 0.9);
    if (current && item.x - endX > threshold) {
      cells.push(current.trim());
      current = '';
    }
    if (current && item.x - endX > item.size * 0.25 && !isCjk(current.at(-1)) && !isCjk(item.str[0])) {
      current += ' ';
    }
    current += item.str;
    endX = item.x + item.str.length * item.size * 0.55;
  }
  if (current.trim()) cells.push(current.trim());
  return cells;
}

function buildLines(items: PdfTextItem[]): PdfLine[] {
  const sorted = items.filter((item) => item.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: PdfLine[] = [];
  for (const item of sorted) {
    const tolerance = Math.max(2, item.size * 0.45);
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) <= tolerance) {
      last.items.push(item);
      last.size = Math.max(last.size, item.size);
    } else {
      lines.push({ y: item.y, size: item.size, items: [item], text: '', cells: [] });
    }
  }
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    line.cells = splitCells(line.items);
    line.text = line.cells.join(' ').replace(/\s+/g, ' ').trim();
  }
  return lines.filter((line) => line.text.length > 0);
}

/** 把一页的文本项转为 Markdown 内容 */
export function pdfPageToMarkdown(items: PdfTextItem[]): string {
  if (items.length === 0) return '';
  const lines = buildLines(items);
  if (lines.length === 0) return '';
  const counts = new Map<number, number>();
  for (const line of lines) {
    const rounded = Math.round(line.size * 10) / 10;
    counts.set(rounded, (counts.get(rounded) ?? 0) + 1);
  }
  let bodySize = 12;
  let maxCount = 0;
  for (const [size, count] of counts) {
    if (count > maxCount || (count === maxCount && size < bodySize)) {
      maxCount = count;
      bodySize = size;
    }
  }

  const blocks: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const colCount = lines[index].cells.length;
    if (colCount >= 2) {
      let end = index + 1;
      while (end < lines.length && lines[end].cells.length === colCount && end - index < 40) end += 1;
      if (end - index >= 2) {
        blocks.push(tableToMarkdown(lines.slice(index, end).map((line) => line.cells)));
        index = end;
        continue;
      }
    }
    const line = lines[index];
    const text = line.text;
    if (line.size >= bodySize * 1.35 && text.length <= 60) {
      blocks.push(`## ${escapeMarkdownText(text)}`);
    } else if (line.size >= bodySize * 1.15 && text.length <= 80) {
      blocks.push(`### ${escapeMarkdownText(text)}`);
    } else if (/^\s*(?:[-*•]|\d+[.)])\s+/.test(text)) {
      blocks.push(text.replace(/^•\s+/, '- '));
    } else {
      blocks.push(escapeMarkdownText(text));
    }
    index += 1;
  }
  return blocks.join('\n\n');
}
