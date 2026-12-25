/**
 * Markdown 编辑器的格式操作：根据当前选区生成最小文本替换与新的选区。
 * 加粗/斜体/删除线/行内代码/标题/列表/引用/代码块/链接均使用 Markdown 语法；
 * 下划线与文字颜色没有标准 Markdown 语法，保留内联 HTML 作为扩展。
 */

export type MarkdownFormatKind = 'bold' | 'italic' | 'strike' | 'inlineCode' | 'underline';
export type LineBlockKind = 'quote' | 'bullet' | 'ordered' | 'task';
export type HeadingLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type InlineStyleProperty = 'color' | 'font-size';

export interface FormatAction {
  changes: { from: number; to: number; insert: string };
  selection: { anchor: number; head: number };
}

const PLACEHOLDER = '文字';

function clampRange(docLength: number, rawFrom: number, rawTo: number): { from: number; to: number } {
  const from = Math.max(0, Math.min(rawFrom, docLength));
  const to = Math.max(0, Math.min(rawTo, docLength));
  return from <= to ? { from, to } : { from: to, to: from };
}

function markersFor(kind: MarkdownFormatKind): [string, string] {
  switch (kind) {
    case 'bold':
      return ['**', '**'];
    case 'italic':
      return ['*', '*'];
    case 'strike':
      return ['~~', '~~'];
    case 'inlineCode':
      return ['`', '`'];
    case 'underline':
      return ['<u>', '</u>'];
  }
}

function starRunLength(doc: string, index: number, step: -1 | 1): number {
  let count = 0;
  for (let cursor = index; cursor >= 0 && cursor < doc.length && doc[cursor] === '*'; cursor += step) {
    count += 1;
  }
  return count;
}

/** 切换行内格式；空选区时插入占位文字并选中它，方便继续替换 */
export function toggleMarkdownFormat(
  doc: string,
  rawFrom: number,
  rawTo: number,
  kind: MarkdownFormatKind,
): FormatAction {
  const { from, to } = clampRange(doc.length, rawFrom, rawTo);
  const [open, close] = markersFor(kind);

  if (from === to) {
    const insert = `${open}${PLACEHOLDER}${close}`;
    return {
      changes: { from, to, insert },
      selection: { anchor: from + open.length, head: from + open.length + PLACEHOLDER.length },
    };
  }

  const selected = doc.slice(from, to);
  const leading = selected.match(/^\s*/)?.[0] ?? '';
  const trailing = selected.match(/\s*$/)?.[0] ?? '';
  const core = selected.slice(leading.length, selected.length - trailing.length);

  if (core.length === 0) {
    const insert = `${leading}${open}${PLACEHOLDER}${close}${trailing}`;
    const innerStart = from + leading.length + open.length;
    return {
      changes: { from, to, insert },
      selection: { anchor: innerStart, head: innerStart + PLACEHOLDER.length },
    };
  }

  // 选区本身（忽略两侧空白）包含完整包裹标记：直接去掉标记
  if (
    core.length >= open.length + close.length &&
    core.startsWith(open) &&
    core.endsWith(close)
  ) {
    const inner = core.slice(open.length, core.length - close.length);
    const insert = `${leading}${inner}${trailing}`;
    const innerStart = from + leading.length;
    return {
      changes: { from, to, insert },
      selection: { anchor: innerStart, head: innerStart + inner.length },
    };
  }

  // 选区紧贴外侧已有完整标记：去掉外侧标记（斜体需排除粗体 ** 的干扰）
  if (leading.length === 0 && trailing.length === 0) {
    const before = doc.slice(Math.max(0, from - open.length), from);
    const after = doc.slice(to, to + close.length);
    let canUnwrap = before === open && after === close;
    if (canUnwrap && kind === 'italic') {
      canUnwrap =
        starRunLength(doc, from - 1, -1) % 2 === 1 &&
        starRunLength(doc, to, 1) % 2 === 1;
    }
    if (canUnwrap) {
      const nextFrom = from - open.length;
      return {
        changes: { from: nextFrom, to: to + close.length, insert: selected },
        selection: { anchor: nextFrom, head: nextFrom + selected.length },
      };
    }
  }

  // 两侧空白留在标记外，避免 ** 与文字之间出现空格导致 Markdown 不解析
  const insert = `${leading}${open}${core}${close}${trailing}`;
  const innerStart = from + leading.length + open.length;
  return {
    changes: { from, to, insert },
    selection: { anchor: innerStart, head: innerStart + core.length },
  };
}

/* ==================== 行级块格式（标题/列表/引用） ==================== */

interface SegmentInfo {
  start: number;
  end: number;
  lines: string[];
}

function selectedSegment(doc: string, rawFrom: number, rawTo: number): SegmentInfo {
  const { from, to } = clampRange(doc.length, rawFrom, rawTo);
  const start = doc.lastIndexOf('\n', from - 1) + 1;
  let end = doc.indexOf('\n', to);
  if (end === -1) end = doc.length;
  // 选区恰好以换行结尾时，不把下一行算进去
  if (to > from && doc[to - 1] === '\n') end = to - 1;
  return { start, end, lines: doc.slice(start, end).split('\n') };
}

function mapSegmentOffset(
  start: number,
  oldLines: string[],
  newLines: string[],
  offset: number,
): number {
  let relative = offset - start;
  let oldAcc = 0;
  let newAcc = 0;
  for (let index = 0; index < oldLines.length; index += 1) {
    const oldLength = oldLines[index].length;
    const oldLineEnd = oldAcc + oldLength;
    if (relative <= oldLineEnd || index === oldLines.length - 1) {
      const column = Math.max(0, Math.min(relative - oldAcc, oldLength));
      const newLength = newLines[index]?.length ?? 0;
      const newColumn = Math.max(0, Math.min(column + (newLength - oldLength), newLength));
      return start + newAcc + newColumn;
    }
    oldAcc = oldLineEnd + 1;
    newAcc += (newLines[index]?.length ?? 0) + 1;
  }
  return start + newLines.join('\n').length;
}

function actionForSegmentReplace(
  from: number,
  to: number,
  segment: SegmentInfo,
  newLines: string[],
): FormatAction {
  const insert = newLines.join('\n');
  const anchor = mapSegmentOffset(segment.start, segment.lines, newLines, from);
  const head = mapSegmentOffset(segment.start, segment.lines, newLines, to);
  return {
    changes: { from: segment.start, to: segment.end, insert },
    selection: { anchor, head },
  };
}

const HEADING_RE = /^ {0,3}(#{1,6})[ \t]+/;

/** 设置选区所在行的标题等级（0 表示正文）；同一等级再次点击会取消标题 */
export function setHeadingLevel(
  doc: string,
  rawFrom: number,
  rawTo: number,
  level: HeadingLevel,
): FormatAction {
  const { from, to } = clampRange(doc.length, rawFrom, rawTo);
  const segment = selectedSegment(doc, from, to);
  const nonEmpty = segment.lines.filter((line) => line.trim().length > 0);
  const currentLevels = nonEmpty.map((line) => {
    const match = line.match(HEADING_RE);
    return match ? match[1].length : 0;
  });
  let target: number = level;
  if (level > 0 && nonEmpty.length > 0 && currentLevels.every((item) => item === level)) {
    target = 0;
  }
  const newLines = segment.lines.map((line) => {
    const content = line.replace(HEADING_RE, '');
    if (!content.trim()) {
      if (segment.lines.length === 1 && target > 0) {
        return `${'#'.repeat(target)} `;
      }
      return line;
    }
    return target > 0 ? `${'#'.repeat(target)} ${content}` : content;
  });
  return actionForSegmentReplace(from, to, segment, newLines);
}

const BLOCK_PATTERNS: Record<
  LineBlockKind,
  { add: string; detect: RegExp; strip: RegExp }
> = {
  quote: {
    add: '> ',
    detect: /^\s*> /,
    strip: /^(\s*)> ?/,
  },
  bullet: {
    add: '- ',
    detect: /^\s*[-*+] (?!\[[ xX]\] )/,
    strip: /^(\s*)[-*+] /,
  },
  ordered: {
    add: '1. ',
    detect: /^\s*\d+[.)] /,
    strip: /^(\s*)\d+[.)] /,
  },
  task: {
    add: '- [ ] ',
    detect: /^\s*[-*+] \[[ xX]\] /,
    strip: /^(\s*)[-*+] \[[ xX]\] /,
  },
};

/** 切换选中行的引用/无序列表/有序列表/任务列表 */
export function toggleLineBlock(
  doc: string,
  rawFrom: number,
  rawTo: number,
  kind: LineBlockKind,
): FormatAction {
  const { from, to } = clampRange(doc.length, rawFrom, rawTo);
  const segment = selectedSegment(doc, from, to);
  const pattern = BLOCK_PATTERNS[kind];
  const nonEmpty = segment.lines.filter((line) => line.trim().length > 0);
  const allMatch = nonEmpty.length > 0 && nonEmpty.every((line) => pattern.detect.test(line));

  let order = 0;
  const newLines = segment.lines.map((line) => {
    if (!line.trim()) return line;
    if (allMatch) return line.replace(pattern.strip, '$1');
    order += 1;
    const indent = line.match(/^\s*/)?.[0] ?? '';
    let content = line.slice(indent.length);
    if (kind === 'quote') {
      if (pattern.detect.test(line)) return line;
      return `${indent}> ${content}`;
    }
    // 列表类：先去掉已有列表/任务标记，再加上目标标记
    content = content.replace(/^([-*+] \[[ xX]\] |[-*+] |\d+[.)] )/, '');
    if (kind === 'ordered') return `${indent}${order}. ${content}`;
    return `${indent}${pattern.add}${content}`;
  });
  return actionForSegmentReplace(from, to, segment, newLines);
}

/* ==================== 链接与代码块 ==================== */

export function insertMarkdownLink(doc: string, rawFrom: number, rawTo: number): FormatAction {
  const { from, to } = clampRange(doc.length, rawFrom, rawTo);
  if (from === to) {
    const insert = '[链接文字](https://)';
    return {
      changes: { from, to, insert },
      selection: { anchor: from + 1, head: from + 1 + '链接文字'.length },
    };
  }
  const selected = doc.slice(from, to);
  const url = 'https://';
  const insert = `[${selected}](${url})`;
  const urlStart = from + 1 + selected.length + 2;
  return {
    changes: { from, to, insert },
    selection: { anchor: urlStart, head: urlStart + url.length },
  };
}

export function insertCodeBlock(
  doc: string,
  rawFrom: number,
  rawTo: number,
  language = '',
): FormatAction {
  const { from, to } = clampRange(doc.length, rawFrom, rawTo);
  const fence = '```';
  const lang = language.trim();
  const prefix = from > 0 && doc[from - 1] !== '\n' ? '\n' : '';
  const suffix = to < doc.length && doc[to] !== '\n' ? '\n' : '';
  if (from === to) {
    const placeholder = '代码';
    const insert = `${prefix}${fence}${lang}\n${placeholder}\n${fence}${suffix}`;
    const contentStart = from + prefix.length + fence.length + lang.length + 1;
    return {
      changes: { from, to, insert },
      selection: { anchor: contentStart, head: contentStart + placeholder.length },
    };
  }
  const selected = doc.slice(from, to);
  const insert = `${prefix}${fence}${lang}\n${selected}\n${fence}${suffix}`;
  const contentStart = from + prefix.length + fence.length + lang.length + 1;
  return {
    changes: { from, to, insert },
    selection: { anchor: contentStart, head: contentStart + selected.length },
  };
}

/* ==================== 内联样式扩展（颜色/任意字号） ==================== */

interface StyleDeclaration {
  property: string;
  value: string;
}

interface OuterSpan {
  start: number;
  end: number;
  style: string;
}

function parseStyleDeclarations(style: string): StyleDeclaration[] {
  const declarations: StyleDeclaration[] = [];
  for (const part of style.split(';')) {
    const separator = part.indexOf(':');
    if (separator < 0) continue;
    const property = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (property && value) declarations.push({ property, value });
  }
  return declarations;
}

function serializeStyleDeclarations(declarations: StyleDeclaration[]): string {
  return declarations.map((item) => `${item.property}: ${item.value}`).join('; ');
}

function findOuterSpan(doc: string, from: number, to: number): OuterSpan | null {
  if (from <= 0) return null;
  const openPrefix = '<span style="';
  const closeTag = '</span>';
  if (!doc.startsWith(closeTag, to)) return null;
  const before = doc.slice(0, from);
  if (!before.endsWith('">')) return null;
  const openStart = before.lastIndexOf(openPrefix);
  if (openStart < 0) return null;
  const style = before.slice(openStart + openPrefix.length, from - 2);
  if (style.includes('"')) return null;
  return { start: openStart, end: to + closeTag.length, style };
}

export function applyInlineStyle(
  doc: string,
  rawFrom: number,
  rawTo: number,
  property: InlineStyleProperty,
  value: string,
): FormatAction {
  const { from, to } = clampRange(doc.length, rawFrom, rawTo);

  if (from === to) {
    const open = `<span style="${property}: ${value}">`;
    const insert = `${open}${PLACEHOLDER}</span>`;
    return {
      changes: { from, to, insert },
      selection: { anchor: from + open.length, head: from + open.length + PLACEHOLDER.length },
    };
  }

  const inner = doc.slice(from, to);
  const outer = findOuterSpan(doc, from, to);
  if (outer) {
    const declarations = parseStyleDeclarations(outer.style);
    const index = declarations.findIndex(
      (item) => item.property.toLowerCase() === property.toLowerCase(),
    );
    if (index >= 0 && declarations[index].value.toLowerCase() === value.toLowerCase()) {
      declarations.splice(index, 1);
    } else if (index >= 0) {
      declarations[index] = { property, value };
    } else {
      declarations.push({ property, value });
    }
    if (declarations.length === 0) {
      return {
        changes: { from: outer.start, to: outer.end, insert: inner },
        selection: { anchor: outer.start, head: outer.start + inner.length },
      };
    }
    const open = `<span style="${serializeStyleDeclarations(declarations)}">`;
    const innerStart = outer.start + open.length;
    return {
      changes: { from: outer.start, to: outer.end, insert: `${open}${inner}</span>` },
      selection: { anchor: innerStart, head: innerStart + inner.length },
    };
  }

  const open = `<span style="${property}: ${value}">`;
  return {
    changes: { from, to, insert: `${open}${inner}</span>` },
    selection: { anchor: from + open.length, head: from + open.length + inner.length },
  };
}
