import { IconButton, type IconName } from '@/components/Icon';
import type { AnimSpec, SlideElement } from '@/core/model/types';
import { AnimationControls } from '@/features/animations/AnimationControls';
import { useI18n, type MessageKey } from '@/i18n';
import type { ElementToolKind } from './createElement';
import type { ZOrderAction } from './useAnnotationEditor';

interface AnnotationToolbarProps {
  editable: boolean;
  selected: SlideElement | null;
  selectedCount: number;
  cropActive: boolean;
  onToggleCrop: () => void;
  onResetCrop: () => void;
  canUndoLayout: boolean;
  canRedoLayout: boolean;
  onUndoLayout: () => void;
  onRedoLayout: () => void;
  onAdd: (kind: ElementToolKind) => void;
  onUpdateSelected: (updater: (element: SlideElement) => SlideElement) => void;
  onDeleteSelected: () => void;
  onReorder: (action: ZOrderAction) => void;
  canBringToCanvas: boolean;
  onBringToCanvas: () => void;
}

const ORDER_BUTTONS: Array<{
  action: ZOrderAction;
  titleKey: MessageKey;
  icon: IconName;
}> = [
  { action: 'back', titleKey: 'annotate.backTitle', icon: 'layerBack' },
  { action: 'backward', titleKey: 'annotate.backwardTitle', icon: 'layerBackward' },
  { action: 'forward', titleKey: 'annotate.forwardTitle', icon: 'layerForward' },
  { action: 'front', titleKey: 'annotate.frontTitle', icon: 'layerFront' },
];

const ADD_BUTTONS: Array<{ kind: ElementToolKind; labelKey: MessageKey; icon: IconName }> = [
  { kind: 'redBox', labelKey: 'annotate.redBox', icon: 'square' },
  { kind: 'redCircle', labelKey: 'annotate.redCircle', icon: 'circle' },
  { kind: 'arrow', labelKey: 'annotate.arrow', icon: 'arrow' },
  { kind: 'divider', labelKey: 'annotate.divider', icon: 'divider' },
  { kind: 'text', labelKey: 'annotate.text', icon: 'text' },
];

type StrokeElement = Extract<SlideElement, { type: 'shape' | 'arrow' | 'divider' }>;
type RotatableBox = Extract<SlideElement, { type: 'shape' | 'text' | 'image' }>;

function isStrokeElement(element: SlideElement): element is StrokeElement {
  return element.type === 'shape' || element.type === 'arrow' || element.type === 'divider';
}

function isRotatableBox(element: SlideElement): element is RotatableBox {
  return element.type === 'shape' || element.type === 'text' || element.type === 'image';
}

function colorInputValue(color: string | undefined, fallback: string): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color.toLowerCase();
  if (color && /^#[0-9a-fA-F]{3}$/.test(color)) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

/** 幻灯片预览上方的标注工具栏：添加元素与编辑选中元素属性 */
export function AnnotationToolbar({
  editable,
  selected,
  selectedCount,
  cropActive,
  onToggleCrop,
  onResetCrop,
  canUndoLayout,
  canRedoLayout,
  onUndoLayout,
  onRedoLayout,
  onAdd,
  onUpdateSelected,
  onDeleteSelected,
  onReorder,
  canBringToCanvas,
  onBringToCanvas,
}: AnnotationToolbarProps) {
  const { t } = useI18n();
  const strokeElement = selected && isStrokeElement(selected) ? selected : null;

  const setStrokeColor = (color: string) => {
    onUpdateSelected((element) => {
      if (element.type === 'shape') {
        return {
          ...element,
          stroke: element.stroke
            ? { ...element.stroke, color }
            : { color, width: 3, dash: 'solid' },
        };
      }
      if (element.type === 'arrow' || element.type === 'divider') {
        return { ...element, stroke: { ...element.stroke, color } };
      }
      return element;
    });
  };

  const setStrokeWidth = (width: number) => {
    const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
    onUpdateSelected((element) => {
      if (element.type === 'shape') {
        return {
          ...element,
          stroke: element.stroke
            ? { ...element.stroke, width: safeWidth }
            : { color: '#e8463a', width: safeWidth, dash: 'solid' },
        };
      }
      if (element.type === 'arrow' || element.type === 'divider') {
        return { ...element, stroke: { ...element.stroke, width: safeWidth } };
      }
      return element;
    });
  };

  const setDash = (dash: 'solid' | 'dashed' | 'dotted') => {
    onUpdateSelected((element) => {
      if (element.type === 'shape') {
        return {
          ...element,
          stroke: element.stroke
            ? { ...element.stroke, dash }
            : { color: '#e8463a', width: 3, dash },
        };
      }
      if (element.type === 'arrow' || element.type === 'divider') {
        return { ...element, stroke: { ...element.stroke, dash } };
      }
      return element;
    });
  };

  const setRotation = (rotation: number) => {
    onUpdateSelected((element) => {
      if (!isRotatableBox(element)) return element;
      return { ...element, rotation: Number.isFinite(rotation) ? rotation : 0 };
    });
  };

  return (
    <div className="annotation-toolbar">
      <span className="tool-label">{t('annotate.canvas')}</span>
      <IconButton
        name="undo"
        title={t('annotate.undoTitle')}
        disabled={!editable || !canUndoLayout}
        onClick={onUndoLayout}
      />
      <IconButton
        name="redo"
        title={t('annotate.redoTitle')}
        disabled={!editable || !canRedoLayout}
        onClick={onRedoLayout}
      />
      {editable && canBringToCanvas && (
        <IconButton
          name="bringHome"
          title={t('annotate.bringToCanvasTitle')}
          onClick={onBringToCanvas}
        />
      )}
      <span className="tool-divider" />
      <span className="tool-label">{t('annotate.label')}</span>
      {ADD_BUTTONS.map((button) => (
        <IconButton
          key={button.kind}
          name={button.icon}
          title={t(button.labelKey)}
          onClick={() => onAdd(button.kind)}
          disabled={!editable}
        />
      ))}
      {!editable && (
        <span className="tool-hint">{t('annotate.hintOpen')}</span>
      )}
      {editable && !selected && selectedCount <= 1 && (
        <span className="tool-hint">{t('annotate.hintEmpty')}</span>
      )}
      {editable && selectedCount > 1 && (
        <>
          <span className="tool-hint">
            {t('annotate.multiCount', { count: selectedCount })}
          </span>
          <IconButton
            name="trash"
            title={t('annotate.deleteSelected')}
            className="tool-delete"
            onClick={onDeleteSelected}
          />
        </>
      )}
      {editable && selected && (
        <>
          <span className="tool-divider" />
          {strokeElement && (
            <>
              <label className="tool-field">
                {t('annotate.line')}
                <input
                  type="color"
                  value={colorInputValue(strokeElement.stroke?.color, '#e8463a')}
                  onChange={(event) => setStrokeColor(event.target.value)}
                />
              </label>
              <label className="tool-field">
                {t('annotate.thickness')}
                <input
                  type="number"
                  className="tool-number"
                  min={1}
                  max={20}
                  step={1}
                  value={strokeElement.stroke?.width ?? 3}
                  onChange={(event) => setStrokeWidth(Number(event.target.value))}
                />
              </label>
              <label className="tool-field">
                {t('annotate.dash')}
                <select
                  className="tool-select"
                  value={strokeElement.stroke?.dash ?? 'solid'}
                  onChange={(event) =>
                    setDash(event.target.value as 'solid' | 'dashed' | 'dotted')
                  }
                >
                  <option value="solid">{t('annotate.solid')}</option>
                  <option value="dashed">{t('annotate.dashed')}</option>
                  <option value="dotted">{t('annotate.dotted')}</option>
                </select>
              </label>
            </>
          )}

          {selected.type === 'shape' && (
            <>
              <label className="tool-field">
                <input
                  type="checkbox"
                  checked={selected.fill === 'none'}
                  onChange={(event) =>
                    onUpdateSelected((element) =>
                      element.type === 'shape'
                        ? { ...element, fill: event.target.checked ? 'none' : '#ffffff' }
                        : element,
                    )
                  }
                />
                {t('annotate.noFill')}
              </label>
              <input
                type="color"
                aria-label={t('annotate.fillColor')}
                value={colorInputValue(selected.fill, '#ffffff')}
                disabled={selected.fill === 'none'}
                onChange={(event) => {
                  const color = event.target.value;
                  onUpdateSelected((element) =>
                    element.type === 'shape' ? { ...element, fill: color } : element,
                  );
                }}
              />
            </>
          )}

          {selected.type === 'image' && (
            <>
              <IconButton
                name="crop"
                title={cropActive ? t('annotate.finishCrop') : t('annotate.crop')}
                active={cropActive}
                onClick={onToggleCrop}
              />
              {selected.crop && (
                <IconButton
                  name="resetImage"
                  title={t('annotate.resetCrop')}
                  onClick={onResetCrop}
                />
              )}
            </>
          )}

          {selected.type === 'text' && (
            <>
              <input
                type="text"
                className="tool-text"
                value={selected.text}
                placeholder={t('annotate.textContent')}
                onChange={(event) => {
                  const text = event.target.value;
                  onUpdateSelected((element) =>
                    element.type === 'text' ? { ...element, text } : element,
                  );
                }}
              />
              <label className="tool-field">
                {t('annotate.fontSize')}
                <input
                  type="number"
                  className="tool-number"
                  min={8}
                  max={120}
                  value={selected.style?.fontSize ?? 30}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    const fontSize = Number.isFinite(value) && value > 0 ? value : 30;
                    onUpdateSelected((element) =>
                      element.type === 'text'
                        ? { ...element, style: { ...element.style, fontSize } }
                        : element,
                    );
                  }}
                />
              </label>
              <label className="tool-field">
                {t('annotate.color')}
                <input
                  type="color"
                  value={colorInputValue(selected.style?.color, '#1f2937')}
                  onChange={(event) => {
                    const color = event.target.value;
                    onUpdateSelected((element) =>
                      element.type === 'text'
                        ? { ...element, style: { ...element.style, color } }
                        : element,
                    );
                  }}
                />
              </label>
            </>
          )}

          {isRotatableBox(selected) && (
            <label className="tool-field">
              {t('annotate.rotate')}
              <input
                type="number"
                className="tool-number"
                step={5}
                value={Math.round(selected.rotation ?? 0)}
                onChange={(event) => setRotation(Number(event.target.value))}
              />
              °
            </label>
          )}

          <span className="tool-divider" />
          <AnimationControls
            anim={selected.anim}
            disabled={!editable}
            onChange={(anim: AnimSpec | undefined) =>
              onUpdateSelected((element) => {
                const next: SlideElement = { ...element, anim };
                if (!anim) delete (next as { anim?: AnimSpec }).anim;
                return next;
              })
            }
          />

          <span className="tool-divider" />
          <span className="tool-field">{t('annotate.layer')}</span>
          {ORDER_BUTTONS.map((button) => (
            <IconButton
              key={button.action}
              name={button.icon}
              title={t(button.titleKey)}
              onClick={() => onReorder(button.action)}
            />
          ))}

          <IconButton
            name="trash"
            title={t('common.delete')}
            className="tool-delete"
            onClick={onDeleteSelected}
          />
        </>
      )}
    </div>
  );
}
