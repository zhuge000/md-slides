import { EditorState } from '@codemirror/state';
import type { DecorationSet, WidgetType } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { createLivePreviewExtension } from './livePreview';

function collectWidgets(decorations: DecorationSet, length: number): WidgetType[] {
  const widgets: WidgetType[] = [];
  decorations.between(0, length, (_from, _to, value) => {
    const widget = (value.spec as { widget?: WidgetType }).widget;
    if (widget) widgets.push(widget);
  });
  return widgets;
}

describe('MD 自动预览的 Mermaid 渲染', () => {
  const doc = ['# 标题', '', '```mermaid', 'flowchart LR', '  A --> B', '```', '', '普通段落'].join('\n');

  it('mermaid 围栏使用 SVG 预览 widget，而不是源码高亮 HTML', () => {
    const field = createLivePreviewExtension();
    const state = EditorState.create({ doc, extensions: [field] });
    const widgets = collectWidgets(state.field(field), doc.length);
    expect(widgets.some((widget) => widget.constructor.name === 'MermaidLiveWidget')).toBe(true);
    const mermaidWidget = widgets.find((widget) => widget.constructor.name === 'MermaidLiveWidget');
    expect((mermaidWidget as unknown as { code: string }).code).toBe('flowchart LR\n  A --> B');
  });

  it('mermaid 预览字号跟随编辑器字号按钮变化', () => {
    const field = createLivePreviewExtension(undefined, 21);
    const state = EditorState.create({ doc, extensions: [field] });
    const widgets = collectWidgets(state.field(field), doc.length);
    const mermaidWidget = widgets.find((widget) => widget.constructor.name === 'MermaidLiveWidget');
    expect((mermaidWidget as unknown as { fontSize: number }).fontSize).toBe(21);
  });

  it('光标进入 mermaid 围栏时回退为源码，方便编辑', () => {
    const field = createLivePreviewExtension();
    const state = EditorState.create({
      doc,
      selection: { anchor: doc.indexOf('flowchart') },
      extensions: [field],
    });
    const widgets = collectWidgets(state.field(field), doc.length);
    expect(widgets.some((widget) => widget.constructor.name === 'MermaidLiveWidget')).toBe(false);
  });
});
