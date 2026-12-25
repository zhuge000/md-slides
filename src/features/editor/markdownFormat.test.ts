import { describe, expect, it } from 'vitest';
import {
  applyInlineStyle,
  insertCodeBlock,
  insertMarkdownLink,
  setHeadingLevel,
  toggleLineBlock,
  toggleMarkdownFormat,
  type FormatAction,
} from './markdownFormat';

function apply(doc: string, action: FormatAction) {
  const next = doc.slice(0, action.changes.from) + action.changes.insert + doc.slice(action.changes.to);
  return { doc: next, selection: action.selection };
}

describe('toggleMarkdownFormat', () => {
  it('用 Markdown 语法加粗并可再次取消', () => {
    const wrapped = apply('前文字后', toggleMarkdownFormat('前文字后', 1, 3, 'bold'));
    expect(wrapped.doc).toBe('前**文字**后');
    expect(wrapped.selection).toEqual({ anchor: 3, head: 5 });

    const unwrapped = apply(
      wrapped.doc,
      toggleMarkdownFormat(wrapped.doc, wrapped.selection.anchor, wrapped.selection.head, 'bold'),
    );
    expect(unwrapped.doc).toBe('前文字后');
  });

  it('斜体不会误删粗体标记', () => {
    const italicOnBold = apply('**文字**', toggleMarkdownFormat('**文字**', 2, 4, 'italic'));
    expect(italicOnBold.doc).toBe('***文字***');
    expect(italicOnBold.selection).toEqual({ anchor: 3, head: 5 });

    const off = apply(
      italicOnBold.doc,
      toggleMarkdownFormat(
        italicOnBold.doc,
        italicOnBold.selection.anchor,
        italicOnBold.selection.head,
        'italic',
      ),
    );
    expect(off.doc).toBe('**文字**');
  });

  it('选区两侧空白保留在标记外', () => {
    const wrapped = apply('  驱动，  ', toggleMarkdownFormat('  驱动，  ', 0, 6, 'bold'));
    expect(wrapped.doc).toBe('  **驱动，**  ');
    expect(wrapped.selection).toEqual({ anchor: 4, head: 7 });
  });

  it('支持删除线与行内代码，空选区插入占位文字并选中', () => {
    expect(apply('abc', toggleMarkdownFormat('abc', 0, 3, 'strike')).doc).toBe('~~abc~~');
    expect(apply('abc', toggleMarkdownFormat('abc', 0, 3, 'inlineCode')).doc).toBe('`abc`');
    const empty = apply('', toggleMarkdownFormat('', 0, 0, 'bold'));
    expect(empty.doc).toBe('**文字**');
    expect(empty.selection).toEqual({ anchor: 2, head: 4 });
  });
});

describe('setHeadingLevel', () => {
  it('把 H2 提升为 H1，再次点击同一等级会取消标题', () => {
    const promoted = apply('## 标题二', setHeadingLevel('## 标题二', 0, 0, 1));
    expect(promoted.doc).toBe('# 标题二');

    const removed = apply('# 标题二', setHeadingLevel('# 标题二', 0, 0, 1));
    expect(removed.doc).toBe('标题二');

    const demoted = apply('# 标题二', setHeadingLevel('# 标题二', 0, 0, 3));
    expect(demoted.doc).toBe('### 标题二');
  });

  it('多行选区会统一设置标题等级', () => {
    const doc = '# 甲\n正文\n## 丙';
    const action = setHeadingLevel(doc, 0, doc.length, 4);
    expect(apply(doc, action).doc).toBe('#### 甲\n#### 正文\n#### 丙');
  });
});

describe('toggleLineBlock', () => {
  it('切换无序列表、有序列表、引用与任务列表', () => {
    const bullet = apply('甲\n乙', toggleLineBlock('甲\n乙', 0, 3, 'bullet'));
    expect(bullet.doc).toBe('- 甲\n- 乙');
    expect(apply(bullet.doc, toggleLineBlock(bullet.doc, 0, bullet.doc.length, 'bullet')).doc).toBe(
      '甲\n乙',
    );

    const ordered = apply('甲\n乙', toggleLineBlock('甲\n乙', 0, 3, 'ordered'));
    expect(ordered.doc).toBe('1. 甲\n2. 乙');

    const quote = apply('> 引用', toggleLineBlock('> 引用', 0, 0, 'quote'));
    expect(quote.doc).toBe('引用');

    const task = apply('待办', toggleLineBlock('待办', 0, 0, 'task'));
    expect(task.doc).toBe('- [ ] 待办');
  });
});

describe('链接、代码块与扩展样式', () => {
  it('插入链接与带语言的代码块', () => {
    const link = apply('点击', insertMarkdownLink('点击', 0, 2));
    expect(link.doc).toBe('[点击](https://)');
    expect(link.selection).toEqual({ anchor: 5, head: 13 });

    const block = apply('print(1)', insertCodeBlock('print(1)', 0, 8, 'python'));
    expect(block.doc).toBe('```python\nprint(1)\n```');
    expect(block.selection).toEqual({ anchor: 10, head: 18 });
  });

  it('颜色通过 span 合并与取消', () => {
    const colored = apply(' hello ', applyInlineStyle(' hello ', 1, 6, 'color', '#e8463a'));
    expect(colored.doc).toBe(' <span style="color: #e8463a">hello</span> ');
    const removed = apply(colored.doc, applyInlineStyle(colored.doc, 30, 35, 'color', '#e8463a'));
    expect(removed.doc).toBe(' hello ');
  });
});
