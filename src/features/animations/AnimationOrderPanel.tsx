import { useEffect, useRef } from 'react';
import { IconButton } from '@/components/Icon';
import {
  buildAnimationSteps,
  listAnimationTargets,
} from '@/core/anim/sequence';
import type { ParsedSlide } from '@/core/markdown/parseDeck';
import type {
  AnimEffect,
  AnimEffectType,
  ElementType,
  SlidePatch,
} from '@/core/model/types';
import { useI18n, type MessageKey } from '@/i18n';
import { blockLabelKey } from './BlockAnimationBar';

interface AnimationOrderPanelProps {
  slide: ParsedSlide;
  patch?: SlidePatch;
  disabled?: boolean;
  /** null 表示正常编辑态；数字表示正在画布上按步骤预览动效 */
  previewStep: number | null;
  /** 当前预览画布选中的动画目标 ID（列表与画布同步高亮） */
  selectedTargetIds: string[];
  onSelectTarget: (targetId: string) => void;
  onChangeOrder: (order: string[]) => void;
  onPreviewStart: () => void;
  onPreviewNext: () => void;
  onPreviewEnd: () => void;
}

function effectLabelKey(effect: AnimEffectType): MessageKey {
  switch (effect) {
    case 'appear':
      return 'anim.fx.appear';
    case 'fade':
      return 'anim.fx.fade';
    case 'flyIn':
      return 'anim.fx.flyIn';
    case 'wipe':
      return 'anim.fx.wipe';
    default:
      return 'anim.fx.zoom';
  }
}

function directionLabelKey(direction: NonNullable<AnimEffect['direction']>): MessageKey {
  switch (direction) {
    case 'right':
      return 'anim.dir.right';
    case 'up':
      return 'anim.dir.up';
    case 'down':
      return 'anim.dir.down';
    default:
      return 'anim.dir.left';
  }
}

function elementLabelKey(type: ElementType): MessageKey {
  switch (type) {
    case 'shape':
      return 'anim.el.shape';
    case 'text':
      return 'anim.el.text';
    case 'image':
      return 'anim.el.image';
    case 'table':
      return 'anim.el.table';
    case 'arrow':
      return 'anim.el.arrow';
    default:
      return 'anim.el.divider';
  }
}

/** 当前页动画顺序面板：按点击步骤展示顺序、支持上移/下移与编辑画布逐步预览 */
export function AnimationOrderPanel({
  slide,
  patch,
  disabled = false,
  previewStep,
  selectedTargetIds,
  onSelectTarget,
  onChangeOrder,
  onPreviewStart,
  onPreviewNext,
  onPreviewEnd,
}: AnimationOrderPanelProps) {
  const { t } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  const targets = listAnimationTargets(slide, patch);
  const steps = buildAnimationSteps(slide, patch);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || selectedTargetIds.length === 0) return;
    for (const targetId of selectedTargetIds) {
      const row = panel.querySelector<HTMLElement>(
        `[data-anim-target="${targetId.replace(/"/g, '\\"')}"]`,
      );
      row?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedTargetIds]);

  const stepOf = new Map<string, number>();
  steps.forEach((step, index) => {
    for (const effect of step.effects) {
      const key = `${effect.targetId}:${effect.phase}`;
      if (!stepOf.has(key)) stepOf.set(key, index);
    }
  });

  const labelFor = (targetId: string, kind: 'block' | 'element'): string => {
    if (kind === 'block') {
      const block = slide.blocks.find((item) => `block:${item.id}` === targetId);
      return block ? t(blockLabelKey(block.type)) : targetId;
    }
    const element = patch?.elements?.find((item) => `element:${item.id}` === targetId);
    return element ? t(elementLabelKey(element.type)) : targetId;
  };

  const move = (index: number, delta: number) => {
    const next = targets.map((item) => item.targetId);
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= next.length) return;
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    onChangeOrder(next);
  };

  return (
    <div className="anim-order-panel" ref={panelRef}>
      <div className="anim-order-head">
        <span className="tool-label">{t('anim.orderTitle')}</span>
        {steps.length > 0 &&
          (previewStep === null ? (
            <IconButton name="play" title={t('anim.previewStart')} onClick={onPreviewStart} />
          ) : (
            <span className="anim-preview-actions">
              <span className="anim-preview-step">
                {t('anim.previewStep', {
                  step: Math.max(0, previewStep + 1),
                  steps: steps.length,
                })}
              </span>
              <IconButton
                name="stepForward"
                title={t('anim.previewNext')}
                disabled={previewStep >= steps.length - 1}
                onClick={onPreviewNext}
              />
              <IconButton name="stop" title={t('anim.previewEnd')} onClick={onPreviewEnd} />
            </span>
          ))}
      </div>
      {targets.length === 0 ? (
        <div className="anim-order-empty">{t('anim.orderEmpty')}</div>
      ) : (
        <div className="anim-order-list">
          {targets.map((target, index) => {
            const inStep = stepOf.get(`${target.targetId}:in`);
            const outStep = stepOf.get(`${target.targetId}:out`);
            const isSelected = selectedTargetIds.includes(target.targetId);
            return (
              <div
                className={`anim-order-row${isSelected ? ' is-selected' : ''}`}
                key={target.targetId}
                data-anim-target={target.targetId}
                onClick={() => onSelectTarget(target.targetId)}
              >
                <span className="anim-order-index">{index + 1}</span>
                <span className="anim-order-name">
                  {labelFor(target.targetId, target.kind)}
                </span>
                <span className="anim-order-effects">
                  {target.anim.in && inStep !== undefined && (
                    <span className="anim-order-badge">
                      {t('anim.in')} · {t(effectLabelKey(target.anim.in.effect))}
                      {target.anim.in.direction
                        ? `（${t(directionLabelKey(target.anim.in.direction))}）`
                        : ''}
                      {' · '}
                      {t('anim.stepN', { step: inStep + 1 })}
                    </span>
                  )}
                  {target.anim.out && outStep !== undefined && (
                    <span className="anim-order-badge anim-order-badge-out">
                      {t('anim.out')} · {t(effectLabelKey(target.anim.out.effect))}
                      {target.anim.out.direction
                        ? `（${t(directionLabelKey(target.anim.out.direction))}）`
                        : ''}
                      {' · '}
                      {t('anim.stepN', { step: outStep + 1 })}
                    </span>
                  )}
                </span>
                <span className="anim-order-actions">
                  <IconButton
                    name="moveUp"
                    title={t('anim.moveUp')}
                    disabled={disabled || previewStep !== null || index === 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      move(index, -1);
                    }}
                  />
                  <IconButton
                    name="moveDown"
                    title={t('anim.moveDown')}
                    disabled={
                      disabled || previewStep !== null || index === targets.length - 1
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      move(index, 1);
                    }}
                  />
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
