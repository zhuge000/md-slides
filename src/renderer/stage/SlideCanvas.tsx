import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { resolveFrozenBoxes } from '@/core/layout/blockBox';
import { planSlideImageHiding } from '@/core/layout/imagePlan';
import { countVideoTags, isVideoBlock } from '@/core/layout/videoBlocks';
import {
  NO_OVERFLOW_FIT,
  sameOverflowFit,
  type OverflowFit,
} from '@/core/layout/overflow';
import type { ParsedSlide } from '@/core/markdown/parseDeck';
import type { SlidePatch, SlideSize } from '@/core/model/types';
import { deckThemeStyle } from '@/core/theme/deckThemes';
import { useI18n } from '@/i18n';
import { BlockView } from '@/renderer/blocks/BlockView';
import { measureSlideOverflow } from './slideFit';
import { SlideElements } from './SlideElements';
import type { TargetAnimationRender } from './animation';

/** 每个 Markdown 空行在流式排版里折算的额外间距（逻辑像素） */
const BLANK_LINE_GAP_PX = 24;

interface SlideCanvasProps {
  slide: ParsedSlide;
  size: SlideSize;
  /** 当前页的布局覆盖（冻结坐标 / 自由元素） */
  patch?: SlidePatch;
  resolveImageSrc?: (src: string) => string;
  /** 外层舞台缩放比例，用于与编辑覆盖层手柄大小配合 */
  baseScale?: number;
  /** 编辑态交互层，渲染在自动适配缩放层内以保证坐标一致 */
  renderOverlay?: (scale: number) => ReactNode;
  /** 编辑工作区：不裁剪画布外内容，方便边看边调整 */
  workspace?: boolean;
  /** 是否启用页面溢出自动缩放（导出测量时关闭，后续统一缩放场景） */
  autoFit?: boolean;
  /** 自动适配结果变化时通知上层显示提示 */
  onOverflowChange?: (fit: OverflowFit) => void;
  /** 正在裁切的图片元素 ID（暂时显示完整原图） */
  uncroppedImageId?: string | null;
  /** 放映动效渲染覆盖（按目标 ID） */
  animations?: Record<string, TargetAnimationRender>;
  /** frontmatter 指定的主题与字体 */
  theme?: string;
  font?: string;
}

/**
 * 页面逻辑画布（未缩放）：编辑预览、全屏放映与导出快照共用同一套 DOM，
 * 保证排版坐标与导出结果一致。
 * 当 Markdown 内容超出画布时，在有限下限内对整页内容做等比缩放并报告溢出状态。
 */
export function SlideCanvas({
  slide,
  size,
  patch,
  resolveImageSrc,
  baseScale = 1,
  renderOverlay,
  autoFit = true,
  onOverflowChange,
  uncroppedImageId,
  animations,
  theme,
  font,
  workspace = false,
}: SlideCanvasProps) {
  const { t } = useI18n();
  const hidden = new Set(patch?.hiddenBlocks ?? []);
  const elements = patch?.elements ?? [];
  const imagePlan = planSlideImageHiding(slide, patch);
  const visibleBlocks = slide.blocks.filter((block) => {
    if (block.chapterHeading) return false;
    if (hidden.has(block.id)) return false;
    if (block.type === 'image' && (imagePlan.hiddenByBlock.get(block.id)?.length ?? 0) > 0) {
      return false;
    }
    return true;
  });
  const boxes = resolveFrozenBoxes(visibleBlocks, patch, size);
  const hasBoxes = boxes !== undefined && Object.keys(boxes).length > 0;

  const contentRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<OverflowFit>(NO_OVERFLOW_FIT);

  useLayoutEffect(() => {
    if (!autoFit) {
      setFit((previous) =>
        sameOverflowFit(previous, NO_OVERFLOW_FIT) ? previous : NO_OVERFLOW_FIT,
      );
      return;
    }
    const content = contentRef.current;
    if (!content) return;

    let cancelled = false;
    const measure = () => {
      if (cancelled) return;
      const current = contentRef.current;
      if (!current) return;
      const next = measureSlideOverflow(current, hasBoxes);
      setFit((previous) => (sameOverflowFit(previous, next) ? previous : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    const blocks = Array.from(content.querySelectorAll<HTMLElement>('.slide-block'));
    blocks.forEach((block) => observer.observe(block));

    const images = Array.from(content.querySelectorAll<HTMLImageElement>('img'));
    images.forEach((image) => {
      observer.observe(image);
      image.addEventListener('load', measure);
      image.addEventListener('error', measure);
    });

    const raf = requestAnimationFrame(measure);
    const timer = window.setTimeout(measure, 100);
    void document.fonts?.ready.then(measure).catch(() => undefined);

    return () => {
      cancelled = true;
      observer.disconnect();
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      images.forEach((image) => {
        image.removeEventListener('load', measure);
        image.removeEventListener('error', measure);
      });
    };
  }, [autoFit, slide, patch, size.w, size.h, hasBoxes]);

  useEffect(() => {
    onOverflowChange?.(fit);
  }, [fit, onOverflowChange]);

  return (
    <div
      className={workspace ? 'stage-canvas stage-canvas-workspace' : 'stage-canvas'}
      data-deck-theme={theme ?? 'default'}
      style={{ width: size.w, height: size.h, ...deckThemeStyle(theme, font) }}
    >
      <div
        className="slide-fit-layer"
        data-fit-scale={fit.scale}
        style={fit.scale !== 1 ? { transform: `scale(${fit.scale})` } : undefined}
      >
        <div
          ref={contentRef}
          className={[
            'slide-content',
            hasBoxes ? 'slide-content-frozen' : '',
            renderOverlay ? 'slide-canvas-editing' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {slide.blocks.length === 0 ? (
            <p className="slide-empty">{t('canvas.empty')}</p>
          ) : (
            slide.blocks.map((block) => {
              const box = boxes?.[block.id];
              const hiddenOrdinals = imagePlan.hiddenByBlock.get(block.id);
              // 独立的图片块整块隐藏以保留占位；段落/列表等只隐藏对应的 img，保留文字
              const wholeHidden =
                hidden.has(block.id) ||
                (block.type === 'image' && (hiddenOrdinals?.length ?? 0) > 0);
              const anim = animations?.[`block:${block.id}`];
              const animStyle: CSSProperties | undefined = anim
                ? {
                    ...(anim.hidden ? { visibility: 'hidden' } : {}),
                    ...(anim.style ?? {}),
                  }
                : undefined;
              if (!box) {
                const view = (
                  <BlockView
                    key={block.id}
                    block={block}
                    resolveImageSrc={resolveImageSrc}
                    hiddenImageOrdinals={hiddenOrdinals}
                    animClassName={anim?.className}
                    animStyle={animStyle}
                    spacing={block.blankBefore * BLANK_LINE_GAP_PX}
                  />
                );
                if (wholeHidden) {
                  return (
                    <div key={block.id} className="block-hidden">
                      {view}
                    </div>
                  );
                }
                return view;
              }
              const frozenClass = [
                'frozen-block',
                isVideoBlock(block) ? 'frozen-video' : '',
                countVideoTags(block) > 1 ? 'frozen-video-multi' : '',
                box.style?.fontSize ? 'frozen-font' : '',
                box.style?.color ? 'frozen-color' : '',
                wholeHidden ? 'block-hidden' : '',
                anim?.className ?? '',
              ]
                .filter(Boolean)
                .join(' ');
              const style: CSSProperties = {
                left: box.x,
                top: box.y,
                width: box.w,
                height: box.h,
                fontSize: box.style?.fontSize,
                color: box.style?.color,
                textAlign: box.style?.align,
                ...animStyle,
              };
              return (
                <div key={block.id} className={frozenClass} style={style}>
                  <BlockView
                    block={block}
                    resolveImageSrc={resolveImageSrc}
                    hiddenImageOrdinals={hiddenOrdinals}
                  />
                </div>
              );
            })
          )}
        </div>
        {elements.length > 0 && (
          <SlideElements
            elements={elements}
            resolveImageSrc={resolveImageSrc}
            uncroppedImageId={uncroppedImageId}
            animations={animations}
          />
        )}
        {renderOverlay?.(baseScale * fit.scale)}
      </div>
    </div>
  );
}
