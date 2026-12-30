/**
 * DOCX 基础导入：解析 OOXML 中的标题、正文、列表、表格、超链接与图片，
 * 按标题层级分页生成可继续编辑的 Markdown + 资源目录。
 * 纯 TypeScript + JSZip，不依赖 Tauri / DOM。
 */
import JSZip from 'jszip';
import {
  buildImportFrontmatter,
  DEFAULT_IMPORT_SLIDE_SIZE,
  type ImportOptions,
  type ImportResult,
  type ImportedAsset,
} from '@/core/import/types';
import {
  attr,
  decodeXml,
  escapeHtmlText,
  escapeMarkdownText,
  parseRelations,
  tableToMarkdown,
  type Relation,
} from '@/core/import/xml';

const SUPPORTED_IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']);
const CONTENT_RE = /<w:hyperlink\b[^>]*>[\s\S]*?<\/w:hyperlink>|<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;

/** 拆分 XML 中同一层级的指定标签（支持嵌套同名标签） */
function splitTopLevel(xml: string, tag: string): string[] {
  const result: string[] = [];
  const openRe = new RegExp(`<${tag}\\b[^>]*>`, 'g');
  const closeTag = `</${tag}>`;
  const nestedRe = new RegExp(`<${tag}\\b[^>]*>|${closeTag.replace('/', '\\/')}`, 'g');
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(xml)) !== null) {
    let depth = 1;
    let pos = openRe.lastIndex;
    nestedRe.lastIndex = pos;
    while (depth > 0) {
      const next = nestedRe.exec(xml);
      if (!next) break;
      depth += next[0] === closeTag ? -1 : 1;
      pos = nestedRe.lastIndex;
    }
    if (depth === 0) {
      result.push(xml.slice(match.index, pos));
      openRe.lastIndex = pos;
    }
  }
  return result;
}

function loadHeadingStyles(xml: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const block of splitTopLevel(xml, 'w:style')) {
    if (attr(block, 'w:type') !== 'paragraph') continue;
    const styleId = attr(block, 'w:styleId');
    if (!styleId) continue;
    const outline = /<w:outlineLvl\b[^>]*w:val="(\d+)"/.exec(block)?.[1];
    const heading = /^Heading(\d)$|^标题\s*(\d)$/i.exec(styleId);
    const level = outline !== undefined ? Number(outline) + 1 : heading ? Number(heading[1] ?? heading[2]) : 0;
    if (level >= 1 && level <= 6) map.set(styleId, level);
  }
  return map;
}

function loadListStyles(xml: string): Map<string, boolean> {
  const abstractOrdered = new Map<string, boolean>();
  for (const block of splitTopLevel(xml, 'w:abstractNum')) {
    const id = attr(block, 'w:abstractNumId');
    if (!id) continue;
    const fmt = /<w:numFmt\b[^>]*w:val="([^"]+)"/.exec(block)?.[1] ?? 'bullet';
    abstractOrdered.set(id, /^(decimal|upperRoman|lowerRoman|upperLetter|lowerLetter)$/.test(fmt));
  }
  const result = new Map<string, boolean>();
  for (const block of splitTopLevel(xml, 'w:num')) {
    const id = attr(block, 'w:numId');
    const abstract = /<w:abstractNumId\b[^>]*w:val="([^"]+)"/.exec(block)?.[1];
    if (id && abstract) result.set(id, abstractOrdered.get(abstract) ?? false);
  }
  return result;
}

interface InlineContext {
  zip: JSZip;
  rels: Map<string, Relation>;
  assets: ImportedAsset[];
  assetsDirName: string;
  assetSeq: number;
  warnings: string[];
}

async function imageMarkdown(block: string, ctx: InlineContext): Promise<string | null> {
  const blip = /<a:blip\b[^>]*r:embed="([^"]+)"|<v:imagedata\b[^>]*r:id="([^"]+)"/.exec(block);
  const rid = blip?.[1] ?? blip?.[2];
  const rel = rid ? ctx.rels.get(rid) : undefined;
  if (!rel || rel.external) return null;
  const ext = (rel.target.split('.').pop() ?? '').toLowerCase();
  if (!SUPPORTED_IMAGE_EXT.has(ext)) {
    ctx.warnings.push(`图片格式 ${ext} 暂不支持，已跳过`);
    return null;
  }
  const file = ctx.zip.file(rel.target);
  if (!file) return null;
  ctx.assetSeq += 1;
  const name = `image-${ctx.assetSeq}.${ext}`;
  ctx.assets.push({ name, bytes: await file.async('uint8array') });
  return `![](${ctx.assetsDirName}/${name})`;
}

async function parseRun(run: string, ctx: InlineContext): Promise<string> {
  let text = '';
  const images: string[] = [];
  const runRe =
    /<w:drawing\b[^>]*>[\s\S]*?<\/w:drawing>|<w:pict\b[^>]*>[\s\S]*?<\/w:pict>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>/g;
  for (const part of run.matchAll(runRe)) {
    if (part[0].startsWith('<w:drawing') || part[0].startsWith('<w:pict')) {
      const image = await imageMarkdown(part[0], ctx);
      if (image) images.push(image);
    } else if (part[1] !== undefined) {
      text += decodeXml(part[1]);
    } else {
      text += ' ';
    }
  }
  const rPr = /<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/.exec(run)?.[1] ?? '';
  const bold = /<w:b\b(?![^>]*w:val="(?:0|false)")/.test(rPr);
  const italic = /<w:i\b(?![^>]*w:val="(?:0|false)")/.test(rPr);
  const strike = /<w:strike\b(?![^>]*w:val="(?:0|false)")/.test(rPr);
  const underline = /<w:u\b[^>]*w:val="(?!none)[^"]+"/.test(rPr);
  const color = /<w:color\b[^>]*w:val="([0-9a-fA-F]{6})"/.exec(rPr)?.[1];
  if (text) {
    if (bold) text = `**${text}**`;
    if (italic) text = `*${text}*`;
    if (strike) text = `~~${text}~~`;
    if (underline) text = `<u>${text}</u>`;
    if (color) text = `<span style="color: #${color.toLowerCase()}">${escapeHtmlText(text)}</span>`;
  }
  return [text, ...images].filter(Boolean).join('\n\n');
}

interface ParsedParagraph {
  markdown: string;
  headingLevel: number;
  listLevel: number | null;
  listOrdered: boolean;
  pageBreakBefore: boolean;
  pageBreakAfter: boolean;
}

async function parseParagraph(
  pXml: string,
  ctx: InlineContext,
  styles: Map<string, number>,
  lists: Map<string, boolean>,
): Promise<ParsedParagraph> {
  const pPr = /<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/.exec(pXml)?.[1] ?? '';
  const styleId = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(pPr)?.[1] ?? '';
  const headingLevel = styles.get(styleId) ?? 0;
  const listLevel = /<w:ilvl\b[^>]*w:val="(\d+)"/.exec(pPr)?.[1];
  const numId = /<w:numId\b[^>]*w:val="(\d+)"/.exec(pPr)?.[1];
  const pageBreakBefore = /<w:pageBreakBefore\b/.test(pPr);
  const pageBreakAfter = /<w:br\b[^>]*w:type="page"/.test(pXml);

  let text = '';
  for (const match of pXml.matchAll(CONTENT_RE)) {
    const block = match[0];
    if (block.startsWith('<w:hyperlink')) {
      const rel = /<w:hyperlink\b[^>]*r:id="([^"]+)"/.exec(block)?.[1];
      const href = rel ? ctx.rels.get(rel)?.target : undefined;
      const label = (await Promise.all(
        [...block.matchAll(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g)].map((run) => parseRun(run[0], ctx)),
      ))
        .join('')
        .trim();
      if (label) text += href ? `[${label}](${href})` : label;
    } else {
      text += await parseRun(block, ctx);
    }
  }
  return {
    markdown: text,
    headingLevel,
    listLevel: listLevel !== undefined ? Number(listLevel) : null,
    listOrdered: numId ? lists.get(numId) ?? false : false,
    pageBreakBefore,
    pageBreakAfter,
  };
}

async function parseCellText(tcXml: string, ctx: InlineContext): Promise<string> {
  const parts: string[] = [];
  for (const p of splitTopLevel(tcXml, 'w:p')) {
    parts.push((await parseParagraph(p, ctx, new Map(), new Map())).markdown);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export async function importDocx(
  bytes: Uint8Array,
  options: ImportOptions = {},
): Promise<ImportResult> {
  const zip = await JSZip.loadAsync(bytes);
  const documentXml = await zip.file('word/document.xml')?.async('string');
  if (!documentXml) throw new Error('DOCX 中没有 word/document.xml');
  const body = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(documentXml)?.[1] ?? '';
  const rels = await parseRelations(zip, 'word/_rels/document.xml.rels', 'word');
  const styles = loadHeadingStyles((await zip.file('word/styles.xml')?.async('string')) ?? '');
  const lists = loadListStyles((await zip.file('word/numbering.xml')?.async('string')) ?? '');
  const warnings: string[] = [];
  const assets: ImportedAsset[] = [];
  const assetsDirName = options.assetsDirName ?? 'imported_assets';
  const ctx: InlineContext = { zip, rels, assets, assetsDirName, assetSeq: 0, warnings };

  const sections: string[][] = [[]];
  let autoPaged = false;
  const pushBlock = (line: string, headingLevel: number, pageBreakBefore: boolean, pageBreakAfter: boolean) => {
    const current = sections[sections.length - 1];
    if (pageBreakBefore && current.length > 0) sections.push([]);
    if (headingLevel === 1 && current.length > 0) {
      sections.push([]);
    } else if (headingLevel === 2 && current.length > 0) {
      const leading = current.length === 1 && /^# /.test(current[0]) ? current.shift()! : null;
      sections.push(leading ? [leading] : []);
    }
    sections[sections.length - 1].push(line);
    if (pageBreakAfter) sections.push([]);
  };

  for (const match of body.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>|<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g)) {
    if (match[0].startsWith('<w:tbl')) {
      const rows: string[][] = [];
      for (const tr of splitTopLevel(match[0], 'w:tr')) {
        const cells: string[] = [];
        for (const tc of splitTopLevel(tr, 'w:tc')) cells.push(await parseCellText(tc, ctx));
        rows.push(cells);
      }
      if (rows.length > 0) pushBlock(tableToMarkdown(rows), 0, false, false);
      continue;
    }
    const parsed = await parseParagraph(match[0], ctx, styles, lists);
    const text = parsed.markdown.trim();
    if (!text) continue;
    let line = text;
    if (parsed.headingLevel > 0) {
      line = `${'#'.repeat(parsed.headingLevel)} ${escapeMarkdownText(text)}`;
    } else if (parsed.listLevel !== null && !text.startsWith('![')) {
      const indent = '  '.repeat(parsed.listLevel);
      line = `${indent}${parsed.listOrdered ? '1.' : '-'} ${escapeMarkdownText(text)}`;
    } else {
      line = escapeMarkdownText(text);
    }
    const current = sections[sections.length - 1];
    if (styles.size === 0 && current.length > 0 && current.join('').length + line.length > 280) {
      sections.push([]);
      autoPaged = true;
    }
    pushBlock(line, parsed.headingLevel, parsed.pageBreakBefore, parsed.pageBreakAfter);
  }

  if (autoPaged) warnings.push('文档未使用标题样式，已按篇幅自动分页');
  const slideMarkdowns = sections
    .map((section) => section.join('\n\n').trim())
    .filter((section) => section.length > 0);
  if (slideMarkdowns.length === 0) throw new Error('DOCX 中没有可导入的内容');
  const frontmatter = buildImportFrontmatter(options);
  return {
    markdown: `${frontmatter}\n${slideMarkdowns.join('\n\n---\n\n')}\n`,
    layout: null,
    assets,
    slideSize: DEFAULT_IMPORT_SLIDE_SIZE,
    slideCount: slideMarkdowns.length,
    warnings,
  };
}
