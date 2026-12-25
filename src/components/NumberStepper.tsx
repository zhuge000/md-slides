import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '@/components/Icon';

interface NumberStepperProps {
  value: number;
  step: number;
  label: string;
  title?: string;
  onChange: (value: number) => void;
}

function format(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** 无上下限的数值输入：可手动输入、上下按钮微调、键盘上下键调整 */
export function NumberStepper({ value, step, label, title, onChange }: NumberStepperProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => format(value));

  // 外部改动同步显示，但输入过程中不覆盖「1.」「0.」这类中间态
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setDraft(format(value));
  }, [value]);

  const stepBy = (direction: number) => {
    const next = Math.round((value + direction * step) * 100) / 100;
    if (next <= 0) return;
    setDraft(format(next));
    onChange(next);
  };

  return (
    <span className="number-stepper">
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        className="number-stepper-input"
        value={draft}
        aria-label={label}
        title={title}
        onChange={(event) => {
          const raw = event.target.value;
          setDraft(raw);
          const parsed = Number(raw);
          if (raw.trim() !== '' && Number.isFinite(parsed) && parsed > 0) onChange(parsed);
        }}
        onBlur={() => setDraft(format(value))}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            stepBy(event.key === 'ArrowUp' ? 1 : -1);
          } else if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
      <span className="number-stepper-buttons">
        <button
          type="button"
          className="number-stepper-step"
          title={`${label} +${step}`}
          aria-label={`${label} +${step}`}
          onClick={() => stepBy(1)}
        >
          <Icon name="chevronUp" size={10} />
        </button>
        <button
          type="button"
          className="number-stepper-step"
          title={`${label} -${step}`}
          aria-label={`${label} -${step}`}
          onClick={() => stepBy(-1)}
        >
          <Icon name="chevronDown" size={10} />
        </button>
      </span>
    </span>
  );
}
