import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  createDeckMarkdown,
  updateDeckMeta,
} from '@/core/markdown/frontmatter';
import {
  DECK_FONTS,
  DECK_THEMES,
  rememberDeckStyle,
  resolveDeckFont,
  resolveDeckTheme,
} from '@/core/theme/deckThemes';
import { useI18n } from '@/i18n';
import { isTauri } from '@/services/tauri';
import {
  pickNewMarkdownPath,
  rememberMarkdownDirectory,
  writeTextExportFile,
} from '@/services/project';
import { useDeckStore } from '@/stores/deckStore';

interface DialogShellProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}

function DialogShell({ title, onClose, children, footer }: DialogShellProps) {
  return (
    <div className="file-dialog-backdrop" onClick={onClose}>
      <div
        className="deck-dialog"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="deck-dialog-head">
          <strong>{title}</strong>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="deck-dialog-body">{children}</div>
        <div className="deck-dialog-foot">{footer}</div>
      </div>
    </div>
  );
}

type Aspect = '16:9' | '4:3';

interface StyleFieldsProps {
  aspect: Aspect;
  theme: string;
  font: string;
  onAspect: (value: Aspect) => void;
  onTheme: (value: string) => void;
  onFont: (value: string) => void;
}

function StyleFields({ aspect, theme, font, onAspect, onTheme, onFont }: StyleFieldsProps) {
  const { t, locale } = useI18n();
  return (
    <div className="deck-style-fields">
      <div className="deck-field">
        <span className="deck-field-label">{t('theme.aspect')}</span>
        <div className="deck-choice-row">
          {(['16:9', '4:3'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={aspect === value ? 'deck-choice is-active' : 'deck-choice'}
              onClick={() => onAspect(value)}
            >
              {value}
            </button>
          ))}
        </div>
      </div>
      <div className="deck-field">
        <span className="deck-field-label">{t('theme.theme')}</span>
        <div className="theme-grid">
          {DECK_THEMES.map((item) => {
            const colors = item.colors;
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={active ? 'theme-card is-active' : 'theme-card'}
                onClick={() => onTheme(item.id)}
              >
                <span
                  className="theme-swatch"
                  style={{
                    background: colors.bg,
                    color: colors.heading,
                    borderColor: colors.border,
                  }}
                >
                  <span style={{ color: colors.heading, fontWeight: 700 }}>Aa</span>
                  <span style={{ color: colors.accent, fontWeight: 700 }}>Aa</span>
                </span>
                <span className="theme-name">{locale === 'zh' ? item.nameZh : item.nameEn}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="deck-field">
        <span className="deck-field-label">{t('theme.font')}</span>
        <select
          className="deck-select"
          value={font}
          onChange={(event) => onFont(event.target.value)}
        >
          {DECK_FONTS.map((item) => (
            <option key={item.id} value={item.id} style={{ fontFamily: item.stack }}>
              {locale === 'zh' ? item.nameZh : item.nameEn}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** 新建演示：选择页面比例、主题配色与字体，创建带 frontmatter 的 Markdown 文件 */
export function NewDeckDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [aspect, setAspect] = useState<Aspect>('16:9');
  const [theme, setTheme] = useState('default');
  const [font, setFont] = useState('sans');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setAspect('16:9');
    setTheme('default');
    setFont('sans');
    setError(null);
    setBusy(false);
  }, [open]);

  if (!open) return null;

  const create = async () => {
    setError(null);
    const markdown = createDeckMarkdown({ title: title.trim() || undefined, aspect, theme, font });
    rememberDeckStyle(theme, font);
    try {
      if (!isTauri()) {
        useDeckStore.getState().setMarkdown(markdown);
        onClose();
        return;
      }
      setBusy(true);
      const safeName =
        (title.trim() || 'demo').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) || 'demo';
      const target = await pickNewMarkdownPath(`${safeName}.md`);
      if (!target) return;
      await writeTextExportFile(target, markdown);
      rememberMarkdownDirectory(target);
      onClose();
      await useDeckStore.getState().openMarkdownFile(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      title={t('theme.newDeckTitle')}
      onClose={onClose}
      footer={
        <>
          <span className="deck-dialog-hint">{t('theme.newDeckHint')}</span>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void create()} disabled={busy}>
            {busy ? t('theme.creating') : t('theme.create')}
          </button>
        </>
      }
    >
      <label className="deck-field">
        <span className="deck-field-label">{t('theme.deckTitle')}</span>
        <input
          type="text"
          className="deck-text-input"
          value={title}
          autoFocus
          placeholder={t('theme.titlePlaceholder')}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void create();
          }}
        />
      </label>
      <StyleFields
        aspect={aspect}
        theme={theme}
        font={font}
        onAspect={setAspect}
        onTheme={setTheme}
        onFont={setFont}
      />
      {error && <div className="deck-dialog-error">{error}</div>}
    </DialogShell>
  );
}

/** 当前文稿主题与页面比例设置（写回 frontmatter，统一作用于预览、放映与导出） */
export function ThemeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const deck = useDeckStore((state) => state.deck);
  const [aspect, setAspect] = useState<Aspect>('16:9');
  const [theme, setTheme] = useState('default');
  const [font, setFont] = useState('sans');

  useEffect(() => {
    if (!open) return;
    setAspect(deck.meta.aspect ?? '16:9');
    setTheme(resolveDeckTheme(deck.meta.theme).id);
    setFont(resolveDeckFont(deck.meta.font).id);
    // 只在打开弹窗时读取当前元信息
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const apply = () => {
    const state = useDeckStore.getState();
    const next = updateDeckMeta(state.markdown, { aspect, theme, font });
    rememberDeckStyle(theme, font);
    if (next !== state.markdown) state.setMarkdown(next);
    onClose();
  };

  return (
    <DialogShell
      title={t('theme.editTitle')}
      onClose={onClose}
      footer={
        <>
          <span className="deck-dialog-hint">{t('theme.editHint')}</span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" onClick={apply}>
            {t('theme.apply')}
          </button>
        </>
      }
    >
      <StyleFields
        aspect={aspect}
        theme={theme}
        font={font}
        onAspect={setAspect}
        onTheme={setTheme}
        onFont={setFont}
      />
    </DialogShell>
  );
}
