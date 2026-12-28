import { cloneElement } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { getImageBaseBox } from '@/core/layout/imageCrop';
import type {
  ArrowElement,
  DividerElement,
  ImageElement,
  ShapeElement,
  SlideElement,
  StrokeStyle,
  TableElement,
  TextElement,
} from '@/core/model/types';
import type { TargetAnimationRender } from './animation';

interface SlideElementsProps {
  elements: SlideElement[];
  resolveImageSrc?: (src: string) => string;
  /** 正在裁切的图片元素暂时按完整原图显示，便于调整裁切框 */
  uncroppedImageId?: string | null;
  /** 放映动效渲染覆盖（按 element:<id> 索引） */
  animations?: Record<string, TargetAnimationRender>;
}

const DASH_CSS: Record<StrokeStyle['dash'], string> = {
  solid: 'solid',
  dashed: 'dashed',
  dotted: 'dotted',
};

function dashArray(stroke: StrokeStyle): string | undefined {
  if (stroke.dash === 'dashed') return `${stroke.width * 3} ${stroke.width * 2}`;
  if (stroke.dash === 'dotted') return `${stroke.width} ${stroke.width * 2}`;
  return undefined;
}

/** 各类 OOXML 箭头端在 10×10 视图框内的形状；起点端水平镜像 */
function markerPath(head: Exclude<ArrowElement['head'], 'none'>, tail: boolean): string {
  switch (head) {
    case 'stealth':
      return tail ? 'M10,0 L0,5 L10,10 L7.5,5 z' : 'M0,0 L10,5 L0,10 L2.5,5 z';
    case 'diamond':
      return 'M0,5 L5,0 L10,5 L5,10 z';
    case 'oval':
      return 'M5,0 A5,5 0 1,0 5,10 A5,5 0 1,0 5,0 z';
    default:
      return tail ? 'M10,0 L0,5 L10,10 z' : 'M0,0 L10,5 L0,10 z';
  }
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function renderShape(element: ShapeElement): ReactElement {
  const borderRadius =
    element.shape === 'ellipse'
      ? '50%'
      : element.shape === 'roundRect'
        ? (element.radius ?? 12)
        : 0;
  const style: CSSProperties = {
    position: 'absolute',
    left: element.x,
    top: element.y,
    width: element.w,
    height: element.h,
    background: element.fill === 'none' ? 'transparent' : element.fill,
    border: element.stroke
      ? `${element.stroke.width}px ${DASH_CSS[element.stroke.dash]} ${element.stroke.color}`
      : undefined,
    borderRadius,
    boxSizing: 'border-box',
    transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
    transformOrigin: 'center',
  };
  return <div key={element.id} style={style} />;
}

function renderLine(element: ArrowElement | DividerElement): ReactElement {
  const [x1, y1] = element.from;
  const [x2, y2] = element.to;
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const width = Math.max(Math.abs(x2 - x1), 1);
  const height = Math.max(Math.abs(y2 - y1), 1);
  const markerBase = `el-arrow-${sanitizeId(element.id)}`;
  const hasHead = element.type === 'arrow' && element.head !== 'none';
  const hasTail = element.type === 'arrow' && Boolean(element.tail && element.tail !== 'none');
  return (
    <svg
      key={element.id}
      style={{ position: 'absolute', left, top, overflow: 'visible' }}
      width={width}
      height={height}
    >
      <defs>
        {hasHead && (
          <marker
            id={`${markerBase}-end`}
            viewBox="0 0 10 10"
            markerWidth={5}
            markerHeight={5}
            refX={9}
            refY={5}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path
              d={markerPath(
                element.type === 'arrow' && element.head !== 'none' ? element.head : 'triangle',
                false,
              )}
              fill={element.stroke.color}
            />
          </marker>
        )}
        {hasTail && (
          <marker
            id={`${markerBase}-start`}
            viewBox="0 0 10 10"
            markerWidth={5}
            markerHeight={5}
            refX={1}
            refY={5}
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path
              d={markerPath(
                element.type === 'arrow' && element.tail && element.tail !== 'none'
                  ? element.tail
                  : 'triangle',
                true,
              )}
              fill={element.stroke.color}
            />
          </marker>
        )}
      </defs>
      <line
        x1={x1 - left}
        y1={y1 - top}
        x2={x2 - left}
        y2={y2 - top}
        stroke={element.stroke.color}
        strokeWidth={element.stroke.width}
        strokeDasharray={dashArray(element.stroke)}
        strokeLinecap="round"
        markerEnd={hasHead ? `url(#${markerBase}-end)` : undefined}
        markerStart={hasTail ? `url(#${markerBase}-start)` : undefined}
      />
    </svg>
  );
}

function renderText(element: TextElement): ReactElement {
  const style: CSSProperties = {
    position: 'absolute',
    left: element.x,
    top: element.y,
    width: element.w,
    height: element.h,
    fontSize: element.style?.fontSize ?? 30,
    color: element.style?.color ?? '#1f2937',
    textAlign: element.style?.align ?? 'left',
    lineHeight: 1.5,
    whiteSpace: 'pre-wrap',
    overflow: 'hidden',
    fontFamily: 'var(--font-sans)',
    transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
    transformOrigin: 'center',
  };
  return <div key={element.id} style={style}>{element.text}</div>;
}

function renderImage(
  element: ImageElement,
  resolveImageSrc?: (src: string) => string,
  uncroppedImageId?: string | null,
): ReactElement {
  const src = resolveImageSrc ? resolveImageSrc(element.src) : element.src;
  const transform = element.rotation ? `rotate(${element.rotation}deg)` : undefined;
  const editingCrop = uncroppedImageId === element.id;
  if (editingCrop) {
    // 裁切编辑时按裁切前的完整尺寸显示原图，裁切框与完整图坐标一致
    const base = getImageBaseBox(element);
    const style: CSSProperties = {
      position: 'absolute',
      left: base.x,
      top: base.y,
      width: base.w,
      height: base.h,
      objectFit: 'fill',
      display: 'block',
      transform,
      transformOrigin: 'center',
    };
    return (
      <img
        key={element.id}
        data-element-id={element.id}
        src={src}
        alt=""
        style={style}
      />
    );
  }
  if (element.crop) {
    const crop = element.crop;
    return (
      <div
        key={element.id}
        data-element-id={element.id}
        style={{
          position: 'absolute',
          left: element.x,
          top: element.y,
          width: element.w,
          height: element.h,
          overflow: 'hidden',
          transform,
          transformOrigin: 'center',
        }}
      >
        <img
          src={src}
          alt=""
          style={{
            position: 'absolute',
            width: `${100 / crop.w}%`,
            height: `${100 / crop.h}%`,
            left: `${(-crop.x * 100) / crop.w}%`,
            top: `${(-crop.y * 100) / crop.h}%`,
            maxWidth: 'none',
            display: 'block',
          }}
        />
      </div>
    );
  }
  const style: CSSProperties = {
    position: 'absolute',
    left: element.x,
    top: element.y,
    width: element.w,
    height: element.h,
    objectFit: editingCrop ? 'fill' : element.fit ?? 'contain',
    display: 'block',
    transform,
    transformOrigin: 'center',
  };
  return (
    <img
      key={element.id}
      data-element-id={element.id}
      src={src}
      alt=""
      style={style}
    />
  );
}

function renderTable(element: TableElement): ReactElement {
  const borderColor = element.style?.borderColor ?? '#d1d5db';
  const cellStyle: CSSProperties = {
    border: `1px solid ${borderColor}`,
    padding: '6px 12px',
    textAlign: 'left',
    fontWeight: 'inherit',
  };
  return (
    <div
      key={element.id}
      style={{
        position: 'absolute',
        left: element.x,
        top: element.y,
        width: element.w,
        height: element.h,
        overflow: 'hidden',
        fontFamily: 'var(--font-sans)',
        transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
        transformOrigin: 'center',
      }}
    >
      <table
        style={{
          width: '100%',
          height: '100%',
          borderCollapse: 'collapse',
          fontSize: element.style?.fontSize ?? 22,
          color: element.style?.color ?? '#1f2937',
          lineHeight: 1.4,
        }}
      >
        <tbody>
          {element.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} style={cellStyle}>
                  {cell.text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type AnimatableElement = ReactElement<{ className?: string; style?: CSSProperties }>;

function applyElementAnimation(
  node: ReactElement,
  animation: TargetAnimationRender | undefined,
): ReactElement {
  if (!animation) return node;
  const target = node as AnimatableElement;
  const nextStyle: CSSProperties = {
    ...(target.props.style ?? {}),
    ...(animation.hidden ? { visibility: 'hidden' } : {}),
    ...(animation.style ?? {}),
  };
  const nextClass = [target.props.className, animation.className]
    .filter(Boolean)
    .join(' ');
  return cloneElement(target, {
    style: nextStyle,
    ...(nextClass ? { className: nextClass } : {}),
  });
}

/** 页面自由元素层：形状、箭头、分割线、独立文本 / 图片 / 表格，按 z 升序叠放 */
export function SlideElements({
  elements,
  resolveImageSrc,
  uncroppedImageId,
  animations,
}: SlideElementsProps) {
  const sorted = [...elements].sort((a, b) => a.z - b.z);
  return (
    <div className="slide-elements" aria-hidden="true">
      {sorted.map((element) => {
        let node: ReactElement | null = null;
        switch (element.type) {
          case 'shape':
            node = renderShape(element);
            break;
          case 'arrow':
          case 'divider':
            node = renderLine(element);
            break;
          case 'text':
            node = renderText(element);
            break;
          case 'image':
            node = renderImage(element, resolveImageSrc, uncroppedImageId);
            break;
          case 'table':
            node = renderTable(element);
            break;
          default:
            node = null;
        }
        if (!node) return null;
        return applyElementAnimation(node, animations?.[`element:${element.id}`]);
      })}
    </div>
  );
}
