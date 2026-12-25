/**
 * 将 Excel / WPS / Google Sheets 复制的表格内容转换为 GFM Markdown 表格。
 * 优先解析剪贴板中的 HTML table（可识别合并单元格的占位），其次解析制表符分隔的纯文本。
 */

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)));
}

function stripHtmlToCellText(html: string): string {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li)>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withBreaks).replace(/\s+/g, ' ').trim();
}

function cellSpan(attributes: string, name: 'colspan' | 'rowspan'): number {
  const match = attributes.match(new RegExp(`${name}\\s*=\\s*["']?(\\d+)`, 'i'));
  if (!match) return 1;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) && value > 0 ? Math.min(value, 100) : 1;
}

/** 解析 HTML 表格为二维文本矩阵，合并单元格保留首格内容、其余格留空 */
export function parseHtmlTableToMatrix(html: string): string[][] | null {
  if (!/<table\b/i.test(html)) return null;
  const rowMatches = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (rowMatches.length === 0) return null;

  const matrix: string[][] = [];
  const occupied = new Map<string, true>();

  rowMatches.forEach((rowMatch, rowIndex) => {
    while (!matrix[rowIndex]) matrix[rowIndex] = [];
    let columnIndex = 0;
    const cellMatches = [
      ...rowMatch[1].matchAll(/<(t[hd])\b([^>]*)>([\s\S]*?)<\/\1>/gi),
    ];
    for (const cellMatch of cellMatches) {
      while (occupied.has(`${rowIndex}:${columnIndex}`)) columnIndex += 1;
      const attrs = cellMatch[2] ?? '';
      const text = stripHtmlToCellText(cellMatch[3] ?? '');
      const colspan = cellSpan(attrs, 'colspan');
      const rowspan = cellSpan(attrs, 'rowspan');
      matrix[rowIndex][columnIndex] = text;
      for (let dr = 0; dr < rowspan; dr += 1) {
        for (let dc = 0; dc < colspan; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const targetRow = rowIndex + dr;
          const targetCol = columnIndex + dc;
          while (!matrix[targetRow]) matrix[targetRow] = [];
          occupied.set(`${targetRow}:${targetCol}`, true);
          if (!matrix[targetRow][targetCol]) matrix[targetRow][targetCol] = '';
        }
      }
      columnIndex += colspan;
    }
  });

  for (const row of matrix) {
    if (!row) continue;
    for (let index = 0; index < row.length; index += 1) {
      if (row[index] === undefined) row[index] = '';
    }
  }
  const rows = matrix.filter((row) => row && row.some((cell) => cell !== ''));
  return rows.length > 0 ? rows : null;
}

/** 解析制表符分隔文本（Excel 纯文本格式）为二维文本矩阵 */
export function parseTsvToMatrix(text: string): string[][] | null {
  if (!text.includes('\t')) return null;
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!normalized.trim()) return null;
  const rows = normalized.split('\n').map((line) => line.split('\t'));
  if (rows.length === 0) return null;
  const columnCount = Math.max(...rows.map((row) => row.length));
  if (columnCount < 2) return null;
  for (const row of rows) {
    while (row.length < columnCount) row.push('');
  }
  return rows.some((row) => row.some((cell) => cell.trim() !== '')) ? rows : null;
}

function escapeTableCell(cell: string): string {
  return cell
    .replace(/\r?\n/g, '<br>')
    .replace(/\|/g, '\\|')
    .trim();
}

export function matrixToGfmTable(matrix: string[][]): string {
  const columnCount = Math.max(...matrix.map((row) => row.length));
  if (columnCount === 0) return '';
  const rows = matrix.map((row) => {
    const cells = row.slice();
    while (cells.length < columnCount) cells.push('');
    return cells.map(escapeTableCell);
  });
  const header = rows[0];
  const separator = header.map(() => '---');
  const body = rows.slice(1);
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ];
  return lines.join('\n');
}

/**
 * 读取剪贴板并转换为 Markdown 表格；不是表格内容时返回 null。
 * 1x1 的单个单元格不当作表格处理，避免普通文本复制被误转。
 */
export function clipboardToMarkdownTable(html: string, text: string): string | null {
  const htmlMatrix = parseHtmlTableToMatrix(html);
  if (htmlMatrix) {
    const columnCount = Math.max(...htmlMatrix.map((row) => row.length));
    const totalCells = htmlMatrix.length * columnCount;
    if (htmlMatrix.length < 2 && columnCount < 2) return null;
    if (totalCells < 2) return null;
    return matrixToGfmTable(htmlMatrix);
  }
  const tsvMatrix = parseTsvToMatrix(text);
  if (!tsvMatrix) return null;
  return matrixToGfmTable(tsvMatrix);
}
