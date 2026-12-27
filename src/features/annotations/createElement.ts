import type { SlideElement, SlideSize } from '@/core/model/types';

export type ElementToolKind = 'redBox' | 'redCircle' | 'arrow' | 'divider' | 'text';

/** 在页面中心生成一个可编辑的默认标注元素 */
export function createDefaultElement(
  kind: ElementToolKind,
  size: SlideSize,
  existing: SlideElement[],
  defaultText = '文字标注',
): SlideElement {
  const maxZ = existing.reduce((max, element) => Math.max(max, element.z), 0);
  const id = `el_${Date.now().toString(36)}_${existing.length}`;
  const cx = Math.round(size.w / 2);
  const cy = Math.round(size.h / 2);
  const base = { id, z: maxZ + 1 };
  const redStroke = { color: '#e8463a', width: 4, dash: 'solid' as const };

  switch (kind) {
    case 'redBox':
      return {
        ...base,
        type: 'shape',
        shape: 'rect',
        x: cx - 160,
        y: cy - 90,
        w: 320,
        h: 180,
        fill: 'none',
        stroke: redStroke,
        radius: 10,
        rotation: 0,
      };
    case 'redCircle':
      return {
        ...base,
        type: 'shape',
        shape: 'ellipse',
        x: cx - 130,
        y: cy - 130,
        w: 260,
        h: 260,
        fill: 'none',
        stroke: redStroke,
        rotation: 0,
      };
    case 'arrow':
      return {
        ...base,
        type: 'arrow',
        from: [cx - 100, cy],
        to: [cx + 120, cy],
        stroke: redStroke,
        head: 'triangle',
      };
    case 'divider':
      return {
        ...base,
        type: 'divider',
        from: [cx - 180, cy],
        to: [cx + 180, cy],
        stroke: { color: '#64748b', width: 3, dash: 'solid' },
      };
    case 'text':
      return {
        ...base,
        type: 'text',
        x: cx - 160,
        y: cy - 40,
        w: 320,
        h: 80,
        text: defaultText,
        style: { fontSize: 30, color: '#e8463a', align: 'left' },
        rotation: 0,
      };
  }
}
