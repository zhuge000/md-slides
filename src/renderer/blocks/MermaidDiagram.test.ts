import { beforeEach, describe, expect, it, vi } from 'vitest';

const { initialize, render } = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock('mermaid', () => ({
  default: { initialize, render },
}));

import {
  MERMAID_FONT_FAMILY,
  getMermaidFontSize,
  normalizeMermaidSvg,
} from './MermaidDiagram';

describe('normalizeMermaidSvg', () => {
  it('把 width=100% 与 max-width 归一化为 viewBox 自然尺寸', () => {
    const input =
      '<svg id="m" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 554px;" viewBox="0 0 554 226"><g/></svg>';
    const output = normalizeMermaidSvg(input);
    expect(output).toContain('width="554"');
    expect(output).toContain('height="226"');
    expect(output).not.toContain('width="100%"');
    expect(output).not.toContain('max-width');
    expect(output).toContain('viewBox="0 0 554 226"');
  });

  it('没有 viewBox 时保持原样', () => {
    expect(normalizeMermaidSvg('<svg width="100%"></svg>')).toBe('<svg width="100%"></svg>');
  });
});

describe('Mermaid 字体度量配置', () => {
  beforeEach(() => {
    vi.resetModules();
    initialize.mockClear();
    render.mockReset();
    render.mockResolvedValue({
      svg: '<svg id="m" viewBox="0 0 100 40" width="100%" style="max-width: 100px;"><g/></svg>',
    });
  });

  it('使用显式字体栈而非 inherit，避免 Canvas 测量宽度偏小导致文字溢出方框', async () => {
    const { renderMermaidAsSvg: renderSvg } = await import('./MermaidDiagram');
    await renderSvg('flowchart LR\n  A --> B', 22);
    expect(initialize).toHaveBeenCalledTimes(1);
    const config = initialize.mock.calls[0][0] as { fontFamily: string };
    expect(config.fontFamily).toBe(MERMAID_FONT_FAMILY);
    expect(config.fontFamily).not.toContain('inherit');
    expect(config.fontFamily.split(',').length).toBeGreaterThan(1);
    // 字号不写死在全局 initialize，而是每次 render 按当前字号传入
    expect(config).not.toHaveProperty('themeVariables');
  });

  it('字号随编辑器字号设置动态缩放，且逐次渲染独立生效', async () => {
    const { renderMermaidAsSvg: renderSvg } = await import('./MermaidDiagram');
    expect(getMermaidFontSize('editor', 14)).toBe(14);
    expect(getMermaidFontSize('editor', 21)).toBe(21);
    expect(getMermaidFontSize('slide', 14)).toBe(22);
    expect(getMermaidFontSize('slide', 21)).toBe(33);

    await renderSvg('flowchart LR\n  A --> B', 14);
    await renderSvg('flowchart LR\n  A --> B', 33);
    const first = render.mock.calls[0][2] as { config: { themeVariables: { fontSize: string } } };
    const second = render.mock.calls[1][2] as { config: { themeVariables: { fontSize: string } } };
    expect(first.config.themeVariables.fontSize).toBe('14px');
    expect(second.config.themeVariables.fontSize).toBe('33px');
  });
});
