import type { AnimEffect, AnimEffectType, AnimSpec, AnimTrigger } from '@/core/model/types';
import { useI18n } from '@/i18n';

interface AnimationControlsProps {
  anim?: AnimSpec;
  disabled?: boolean;
  onChange: (anim: AnimSpec | undefined) => void;
}

const IN_EFFECTS: Array<{ value: AnimEffectType; key: 'anim.fx.appear' | 'anim.fx.fade' | 'anim.fx.flyIn' | 'anim.fx.wipe' | 'anim.fx.zoom' }> = [
  { value: 'appear', key: 'anim.fx.appear' },
  { value: 'fade', key: 'anim.fx.fade' },
  { value: 'flyIn', key: 'anim.fx.flyIn' },
  { value: 'wipe', key: 'anim.fx.wipe' },
  { value: 'zoom', key: 'anim.fx.zoom' },
];

const OUT_EFFECTS = IN_EFFECTS.filter((item) => item.value !== 'appear');

const DIRECTIONS: Array<{ value: NonNullable<AnimEffect['direction']>; key: 'anim.dir.left' | 'anim.dir.right' | 'anim.dir.up' | 'anim.dir.down' }> = [
  { value: 'left', key: 'anim.dir.left' },
  { value: 'right', key: 'anim.dir.right' },
  { value: 'up', key: 'anim.dir.up' },
  { value: 'down', key: 'anim.dir.down' },
];

const TRIGGERS: Array<{ value: AnimTrigger; key: 'anim.trigger.click' | 'anim.trigger.after' | 'anim.trigger.with' }> = [
  { value: 'click', key: 'anim.trigger.click' },
  { value: 'after', key: 'anim.trigger.after' },
  { value: 'with', key: 'anim.trigger.with' },
];

function supportsDirection(effect: AnimEffectType): boolean {
  return effect === 'flyIn' || effect === 'wipe';
}

function defaultEffect(): AnimEffect {
  return { effect: 'fade', trigger: 'click', durationMs: 500 };
}

/** 入场 / 退场动效设置控件（用于自由元素与内容块） */
export function AnimationControls({ anim, disabled = false, onChange }: AnimationControlsProps) {
  const { t } = useI18n();

  const updateEffect = (phase: 'in' | 'out', value: AnimEffectType | 'none') => {
    const next: AnimSpec = { ...(anim ?? {}) };
    if (value === 'none') {
      delete next[phase];
    } else {
      const previous = anim?.[phase];
      const base: AnimEffect = previous ? { ...previous } : defaultEffect();
      const effect: AnimEffect = { ...base, effect: value };
      if (supportsDirection(value) && !effect.direction) effect.direction = 'left';
      if (!supportsDirection(value)) delete effect.direction;
      next[phase] = effect;
    }
    if (!next.in && !next.out) onChange(undefined);
    else onChange(next);
  };

  const updateField = (
    phase: 'in' | 'out',
    patch: Partial<AnimEffect>,
  ) => {
    const current = anim?.[phase];
    if (!current) return;
    const next: AnimSpec = {
      ...(anim ?? {}),
      [phase]: { ...current, ...patch },
    };
    onChange(next);
  };

  const renderPhase = (phase: 'in' | 'out') => {
    const current = anim?.[phase];
    const options = phase === 'in' ? IN_EFFECTS : OUT_EFFECTS;
    const label = phase === 'in' ? t('anim.in') : t('anim.out');
    return (
      <span className="anim-group">
        <label className="tool-field">
          {label}
          <select
            className="tool-select"
            disabled={disabled}
            value={current?.effect ?? 'none'}
            onChange={(event) =>
              updateEffect(phase, event.target.value as AnimEffectType | 'none')
            }
          >
            <option value="none">{t('anim.none')}</option>
            {options.map((item) => (
              <option key={item.value} value={item.value}>
                {t(item.key)}
              </option>
            ))}
          </select>
        </label>
        {current && supportsDirection(current.effect) && (
          <label className="tool-field">
            {t('anim.direction')}
            <select
              className="tool-select"
              disabled={disabled}
              value={current.direction ?? 'left'}
              onChange={(event) =>
                updateField(phase, {
                  direction: event.target.value as AnimEffect['direction'],
                })
              }
            >
              {DIRECTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {t(item.key)}
                </option>
              ))}
            </select>
          </label>
        )}
        {current && (
          <>
            <label className="tool-field">
              {t('anim.trigger')}
              <select
                className="tool-select"
                disabled={disabled}
                value={current.trigger}
                onChange={(event) =>
                  updateField(phase, { trigger: event.target.value as AnimTrigger })
                }
              >
                {TRIGGERS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {t(item.key)}
                  </option>
                ))}
              </select>
            </label>
            <label className="tool-field">
              {t('anim.duration')}
              <input
                type="number"
                className="tool-number"
                disabled={disabled}
                min={100}
                max={5000}
                step={100}
                value={current.durationMs}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  updateField(phase, {
                    durationMs: Number.isFinite(value) && value > 0 ? value : 500,
                  });
                }}
              />
            </label>
          </>
        )}
      </span>
    );
  };

  return (
    <span className="anim-controls">
      <span className="tool-label">{t('anim.label')}</span>
      {renderPhase('in')}
      {renderPhase('out')}
    </span>
  );
}
