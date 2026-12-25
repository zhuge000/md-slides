/**
 * 暗色主题下的 CodeMirror 语法高亮与编辑器界面配色。
 * CodeMirror 的 basicSetup 自带浅色 defaultHighlightStyle，必须用更高优先级的
 * HighlightStyle 覆盖，否则暗色背景上会出现大量低对比度语法标记。
 */
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

const darkHighlightStyle = HighlightStyle.define([
  { tag: [t.heading, t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], color: '#93c5fd', fontWeight: '700' },
  { tag: t.strong, color: '#f8fafc', fontWeight: '700' },
  { tag: t.emphasis, color: '#e2e8f0', fontStyle: 'italic' },
  { tag: t.strikethrough, color: '#94a3b8', textDecoration: 'line-through' },
  { tag: t.link, color: '#60a5fa', textDecoration: 'underline' },
  { tag: t.url, color: '#7dd3fc' },
  { tag: t.monospace, color: '#a5b4fc' },
  { tag: t.quote, color: '#cbd5e1' },
  { tag: [t.list, t.contentSeparator], color: '#94a3b8' },
  { tag: [t.processingInstruction, t.meta, t.documentMeta, t.annotation, t.comment], color: '#94a3b8' },
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.operatorKeyword], color: '#c084fc' },
  { tag: [t.string, t.special(t.string), t.character, t.attributeValue, t.regexp], color: '#86efac' },
  { tag: [t.number, t.bool, t.null, t.atom, t.color], color: '#fbbf24' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName, t.macroName], color: '#93c5fd' },
  { tag: [t.typeName, t.className, t.namespace], color: '#67e8f9' },
  { tag: [t.propertyName, t.attributeName], color: '#f9a8d4' },
  { tag: [t.variableName, t.definition(t.variableName)], color: '#e2e8f0' },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: '#cbd5e1' },
  { tag: [t.tagName, t.angleBracket], color: '#f87171' },
  { tag: [t.invalid, t.special(t.name)], color: '#fca5a5' },
  { tag: t.content, color: '#e2e8f0' },
]);

export const darkEditorTheme = [
  syntaxHighlighting(darkHighlightStyle),
  EditorView.theme(
    {
      '&': {
        colorScheme: 'dark',
        backgroundColor: 'var(--surface)',
        color: 'var(--text)',
      },
      '.cm-content': { caretColor: 'var(--text)' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
      '.cm-gutters': {
        backgroundColor: 'var(--editor-gutter-bg, #12161d)',
        color: '#8492a6',
        borderRight: '1px solid var(--border)',
      },
      '.cm-activeLine': { backgroundColor: 'rgba(148, 163, 184, 0.08)' },
      '.cm-activeLineGutter': { backgroundColor: 'rgba(148, 163, 184, 0.12)', color: '#cbd5e1' },
      '.cm-selectionMatch': { backgroundColor: 'rgba(96, 165, 250, 0.22)' },
      '.cm-matchingBracket': {
        backgroundColor: 'rgba(96, 165, 250, 0.24)',
        outline: '1px solid rgba(96, 165, 250, 0.5)',
      },
      '.cm-specialChar': { color: '#94a3b8' },
      '.cm-foldPlaceholder': {
        backgroundColor: '#232a37',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        color: '#cbd5e1',
      },
      '.cm-tooltip, .cm-tooltip-autocomplete, .cm-panels': {
        backgroundColor: '#1a202b',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        color: '#e2e8f0',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: 'rgba(37, 99, 235, 0.45)',
        color: '#ffffff',
      },
    },
    { dark: true },
  ),
];
