import { describe, expect, it } from 'vitest';
import { normalizeMermaidSvg } from './MermaidDiagram';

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
