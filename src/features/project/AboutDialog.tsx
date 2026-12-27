import { useEffect, useState } from 'react';
import { useI18n } from '@/i18n';
import { displayAppVersion, getAppVersion } from '@/services/tauri';

export const APP_AUTHOR = '朱戈';
export const APP_EMAIL = 'wychs@163.com';
export const APP_DEV_DATE = '2026-12-25';

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [version, setVersion] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void getAppVersion().then((value) => {
      if (active) setVersion(displayAppVersion(value));
    });
    return () => {
      active = false;
    };
  }, []);

  const copyEmail = () => {
    void navigator.clipboard?.writeText(APP_EMAIL).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      },
      () => undefined,
    );
  };

  return (
    <div className="file-dialog-backdrop" onClick={onClose}>
      <div
        className="deck-dialog about-dialog"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="deck-dialog-head">
          <strong>{t('about.title')}</strong>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="deck-dialog-body">
          <div className="about-brand">
            <span className="about-name">{t('app.name')}</span>
            <span className="about-version">v{version}</span>
          </div>
          <dl className="about-list">
            <div>
              <dt>{t('about.author')}</dt>
              <dd>{APP_AUTHOR}</dd>
            </div>
            <div>
              <dt>{t('about.email')}</dt>
              <dd>
                <a href={`mailto:${APP_EMAIL}`}>{APP_EMAIL}</a>
                <button type="button" className="btn btn-ghost btn-sm" onClick={copyEmail}>
                  {copied ? t('about.copied') : t('about.copyEmail')}
                </button>
              </dd>
            </div>
            <div>
              <dt>{t('about.devDate')}</dt>
              <dd>{APP_DEV_DATE}</dd>
            </div>
            <div>
              <dt>{t('about.license')}</dt>
              <dd>MIT</dd>
            </div>
          </dl>
        </div>
        <div className="deck-dialog-foot">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
