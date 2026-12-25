/**
 * A4 打印文档：仅按 Markdown 预览内容流式排版，不涉及幻灯片分页或 layout。
 */
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const PAGE_SEPARATOR_RE = /^ {0,3}-{3,}\s*$/;

/** 去掉 YAML frontmatter 与独占一行的 --- 分页符（保留代码块内的 ---） */
export function stripDeckSyntax(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let start = 0;
  if (lines[0]?.trim() === '---') {
    for (let index = 1; index < lines.length; index += 1) {
      if (lines[index].trim() === '---') {
        start = index + 1;
        break;
      }
    }
  }
  const result: string[] = [];
  let fenceChar: string | null = null;
  let fenceLength = 0;
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index];
    if (fenceChar) {
      const candidate = line.trim();
      if (
        new RegExp(`^${fenceChar === '`' ? '`' : '~'}{${fenceLength},}$`).test(candidate)
      ) {
        fenceChar = null;
        fenceLength = 0;
      }
      result.push(line);
      continue;
    }
    const fence = line.match(FENCE_RE);
    if (fence) {
      fenceChar = fence[1][0];
      fenceLength = fence[1].length;
      result.push(line);
      continue;
    }
    if (PAGE_SEPARATOR_RE.test(line)) continue;
    result.push(line);
  }
  return result.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** HTML 片断转为 XHTML（SVG foreignObject 按 XML 解析，空元素必须自闭合） */
export function toXhtml(html: string): string {
  return html.replace(
    /<(img|br|hr|input|area|base|col|embed|link|meta|param|source|track|wbr)\b([^>]*?)\/?>/gi,
    (_match, tag: string, attrs: string) => `<${tag}${attrs.trimEnd()} />`,
  );
}

/** 按块高度把内容依次装入 A4 页面，返回每页对应的块序号；单块超高时独占一页 */
export function paginateHeights(
  heights: number[],
  availableHeight: number,
  gap = 0,
): number[][] {
  if (heights.length === 0) return [];
  const limit = Math.max(1, availableHeight);
  const pages: number[][] = [];
  let current: number[] = [];
  let used = 0;
  heights.forEach((height, index) => {
    const item = Math.max(0, height);
    if (current.length > 0 && used + gap + item > limit) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(index);
    used += (current.length > 1 ? gap : 0) + item;
  });
  if (current.length > 0) pages.push(current);
  return pages;
}
