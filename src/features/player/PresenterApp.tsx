import { useEffect, useMemo, useState } from 'react';
import { IconButton } from '@/components/Icon';
import { useI18n } from '@/i18n';
import { SlideStage } from '@/renderer/stage/SlideStage';
import { resolveProjectAssetSrc } from '@/services/assets';
import {
  emitPresenterControl,
  emitPresenterReady,
  subscribePresenterState,
  type PresenterControlAction,
  type PresenterPayload,
} from '@/services/presenter';

/** 演讲者窗口应用：显示当前页、备注、下一页提示与页码，控制主窗口放映 */
export function PresenterApp() {
  const { t } = useI18n();
  const [payload, setPayload] = useState<PresenterPayload | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void subscribePresenterState((next) => setPayload(next)).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    void emitPresenterReady();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const elapsed = payload ? Math.max(0, Math.floor((now - payload.startedAt) / 1000)) : 0;
  const elapsedText = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(
    elapsed % 60,
  ).padStart(2, '0')}`;

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        void emitPresenterControl('exit');
      } else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) {
        event.preventDefault();
        void emitPresenterControl('next');
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) {
        event.preventDefault();
        void emitPresenterControl('prev');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const resolveImageSrc = useMemo(
    () => (src: string) => resolveProjectAssetSrc(payload?.projectDir ?? null, src),
    [payload?.projectDir],
  );

  const control = (action: PresenterControlAction) => {
    void emitPresenterControl(action);
  };

  if (!payload) {
    return (
      <div className="presenter-app presenter-empty">
        <p>{t('presenter.waiting')}</p>
        <p className="presenter-hint">{t('presenter.waitingHint')}</p>
      </div>
    );
  }

  return (
    <div className="presenter-app">
      <header className="presenter-head">
        <div>
          <strong>{t('presenter.title')}</strong>
          <span className="presenter-page">
            {t('presenter.pageInfo', { index: payload.index + 1, total: payload.total })}
            {payload.stepCount > 0 &&
              ` · ${t('presenter.stepInfo', {
                step: Math.max(0, payload.step + 1),
                steps: payload.stepCount,
              })}`}
          </span>
          <span className="presenter-timer" title={t('presenter.timerTitle')}>
            {elapsedText}
          </span>
        </div>
        <div className="presenter-controls">
          <IconButton name="prev" title={t('common.prevPage')} onClick={() => control('prev')} />
          <IconButton name="next" title={t('common.nextPage')} onClick={() => control('next')} />
          <IconButton name="swap" title={t('presenter.swapDisplaysTitle')} onClick={() => control('swap')} />
          <IconButton name="exit" title={t('presenter.exit')} onClick={() => control('exit')} />
        </div>
      </header>
      <div className="presenter-body">
        <div className="presenter-preview">
          <div className="presenter-preview-label">{t('presenter.current')}</div>
          <SlideStage
            slide={payload.slide}
            size={payload.size}
            patch={payload.patch}
            resolveImageSrc={resolveImageSrc}
            theme={payload.theme}
            font={payload.font}
          />
        </div>
        <section className="presenter-notes" aria-label={t('presenter.notesAria')}>
          <div className="presenter-notes-label">{t('presenter.notesLabel')}</div>
          <div className="presenter-notes-body">
            {payload.notes ? (
              payload.notes
            ) : (
              <span className="presenter-muted">{t('presenter.noNotes')}</span>
            )}
          </div>
          <div className="presenter-next">
            <div className="presenter-next-label">{t('presenter.next')}</div>
            {payload.nextSlide ? (
              <div className="presenter-next-thumb">
                <SlideStage
                  slide={payload.nextSlide}
                  size={payload.size}
                  patch={payload.nextPatch}
                  resolveImageSrc={resolveImageSrc}
                  theme={payload.theme}
                  font={payload.font}
                />
              </div>
            ) : null}
            <div className="presenter-next-title">
              {payload.nextTitle || t('presenter.lastPage')}
            </div>
            {payload.nextNotes && (
              <div className="presenter-next-notes">{payload.nextNotes}</div>
            )}
          </div>
        </section>
      </div>
      <footer className="presenter-foot">{t('presenter.footer')}</footer>
    </div>
  );
}
