/**
 * 按页面自动适配比例缩放导出场景项：
 * 与预览一致，统一缩放位置、尺寸、字号与线宽，旋转角度保持不变。
 */
import type { SceneItem } from './scene';

export function scaleSceneItem(item: SceneItem, scale: number): SceneItem {
  if (scale === 1) return item;
  switch (item.kind) {
    case 'text':
      return {
        ...item,
        x: item.x * scale,
        y: item.y * scale,
        w: item.w * scale,
        h: item.h * scale,
        fontSize: item.fontSize * scale,
        ...(item.margin !== undefined ? { margin: item.margin * scale } : {}),
        ...(item.line
          ? { line: { ...item.line, width: item.line.width * scale } }
          : {}),
        paragraphs: item.paragraphs.map((paragraph) => ({
          ...paragraph,
          ...(paragraph.fontSize !== undefined
            ? { fontSize: paragraph.fontSize * scale }
            : {}),
          runs: paragraph.runs.map((run) => ({
            ...run,
            ...(run.fontSize !== undefined ? { fontSize: run.fontSize * scale } : {}),
          })),
        })),
      };
    case 'table':
      return {
        ...item,
        x: item.x * scale,
        y: item.y * scale,
        w: item.w * scale,
        h: item.h * scale,
        fontSize: item.fontSize * scale,
        ...(item.colW ? { colW: item.colW.map((value) => value * scale) } : {}),
        ...(item.rowH ? { rowH: item.rowH.map((value) => value * scale) } : {}),
        rows: item.rows.map((row) =>
          row.map((cell) => ({
            ...cell,
            ...(cell.fontSize !== undefined ? { fontSize: cell.fontSize * scale } : {}),
          })),
        ),
      };
    case 'image':
    case 'video':
      return {
        ...item,
        x: item.x * scale,
        y: item.y * scale,
        w: item.w * scale,
        h: item.h * scale,
      };
    case 'shape':
      return {
        ...item,
        x: item.x * scale,
        y: item.y * scale,
        w: item.w * scale,
        h: item.h * scale,
        ...(item.radius !== undefined ? { radius: item.radius * scale } : {}),
        ...(item.stroke
          ? { stroke: { ...item.stroke, width: item.stroke.width * scale } }
          : {}),
      };
    case 'line':
      return {
        ...item,
        from: [item.from[0] * scale, item.from[1] * scale],
        to: [item.to[0] * scale, item.to[1] * scale],
        stroke: { ...item.stroke, width: item.stroke.width * scale },
      };
  }
}

export function scaleSceneItems(items: SceneItem[], scale: number): SceneItem[] {
  if (scale === 1) return items;
  return items.map((item) => scaleSceneItem(item, scale));
}
