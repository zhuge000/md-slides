import type { CSSProperties } from 'react';
import {
  computeAnimationVisuals,
  type AnimationEffectEntry,
  type AnimationStep,
} from '@/core/anim/sequence';

export interface TargetAnimationRender {
  hidden?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** 将当前步骤正在执行的动效转换为 CSS 动画类与时长/延迟样式 */
export function buildActiveAnimationRender(
  active: AnimationEffectEntry | undefined,
  animate: boolean,
): TargetAnimationRender {
  if (!active || !animate) return {};
  const effect = active.effect;
  const direction =
    effect.effect === 'flyIn' || effect.effect === 'wipe' ? effect.direction ?? 'left' : null;
  const className = [
    'md-slides-anim',
    `md-slides-${active.phase}-${effect.effect}`,
    direction ? `md-slides-dir-${direction}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return {
    className,
    style: {
      animationDuration: `${Math.max(1, effect.durationMs)}ms`,
      animationDelay: `${Math.max(0, effect.delayMs ?? 0)}ms`,
    },
  };
}

/** 供放映器与编辑态“预览动效”共用的渲染覆盖表 */
export function buildAnimationRenderMap(
  steps: AnimationStep[],
  step: number,
): Record<string, TargetAnimationRender> {
  const visuals = computeAnimationVisuals(steps, step);
  const map: Record<string, TargetAnimationRender> = {};
  for (const [targetId, visual] of Object.entries(visuals)) {
    const active = buildActiveAnimationRender(visual.active, true);
    map[targetId] = {
      hidden: visual.hidden,
      className: active.className,
      style: {
        ...(visual.hidden ? { visibility: 'hidden' } : {}),
        ...(active.style ?? {}),
      },
    };
  }
  return map;
}
