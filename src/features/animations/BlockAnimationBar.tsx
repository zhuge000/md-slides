import { useEffect, useState } from 'react';
import { IconButton } from '@/components/Icon';
import type { ParsedBlock } from '@/core/markdown/parseDeck';
import type { AnimSpec, BlockType, SlidePatch } from '@/core/model/types';
import { useI18n } from '@/i18n';
import { AnimationControls } from './AnimationControls';

interface BlockAnimationBarProps {
  blocks: ParsedBlock[];
  patch?: SlidePatch;
  disabled?: boolean;
  animPanelOpen?: boolean;
  animPanelDisabled?: boolean;
  onToggleAnimPanel?: () => void;
  onChange: (blockId: string, anim: AnimSpec | undefined) => void;
}

export function blockLabelKey(type: BlockType):
  | 'anim.kind.heading'
  | 'anim.kind.paragraph'
  | 'anim.kind.list'
  | 'anim.kind.blockquote'
  | 'anim.kind.table'
  | 'anim.kind.code'
  | 'anim.kind.math'
  | 'anim.kind.image'
  | 'anim.kind.mermaid'
  | 'anim.kind.thematicBreak'
  | 'anim.kind.html' {
  switch (type) {
    case 'heading':
      return 'anim.kind.heading';
    case 'list':
      return 'anim.kind.list';
    case 'blockquote':
      return 'anim.kind.blockquote';
    case 'table':
      return 'anim.kind.table';
    case 'code':
      return 'anim.kind.code';
    case 'math':
      return 'anim.kind.math';
    case 'image':
      return 'anim.kind.image';
    case 'mermaid':
      return 'anim.kind.mermaid';
    case 'thematicBreak':
      return 'anim.kind.thematicBreak';
    case 'html':
      return 'anim.kind.html';
    default:
      return 'anim.kind.paragraph';
  }
}

/** 预览区下方的内容块动效栏：按块设置入场/退场动效（保存到 slide patch） */
export function BlockAnimationBar({
  blocks,
  patch,
  disabled = false,
  animPanelOpen = false,
  animPanelDisabled = false,
  onToggleAnimPanel,
  onChange,
}: BlockAnimationBarProps) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState('');
  const hidden = new Set(patch?.hiddenBlocks ?? []);
  const visibleBlocks = blocks.filter((block) => !hidden.has(block.id));

  useEffect(() => {
    if (selectedId && !visibleBlocks.some((block) => block.id === selectedId)) {
      setSelectedId('');
    }
  }, [selectedId, visibleBlocks]);

  const selected = visibleBlocks.find((block) => block.id === selectedId);
  const selectedAnim = selected
    ? patch?.blockAnims?.[selected.id] ?? patch?.boxes?.[selected.id]?.anim
    : undefined;

  return (
    <div className="block-anim-bar">
      <label className="tool-field">
        {t('anim.blockTarget')}
        <select
          className="tool-select"
          value={selectedId}
          onChange={(event) => setSelectedId(event.target.value)}
        >
          <option value="">{t('anim.selectBlock')}</option>
          {visibleBlocks.map((block, index) => (
            <option key={block.id} value={block.id}>
              {index + 1}. {t(blockLabelKey(block.type))}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <AnimationControls
          anim={selectedAnim}
          disabled={disabled}
          onChange={(anim) => onChange(selected.id, anim)}
        />
      )}
      {!selected && <span className="tool-hint">{t('anim.blockHint')}</span>}
      {onToggleAnimPanel && (
        <span className="anim-order-toggle">
          <IconButton
            name="animation"
            title={t('stage.animOrderTitle')}
            active={animPanelOpen}
            disabled={animPanelDisabled}
            onClick={onToggleAnimPanel}
          />
        </span>
      )}
    </div>
  );
}
