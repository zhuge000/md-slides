import { useCallback, useEffect, useMemo, useState } from 'react';
import { analyzeAssets, collectImageReferences } from '@/core/assets/references';
import { useI18n } from '@/i18n';
import {
  cleanUnusedProjectAssets,
  confirmAction,
  importProjectAssetFile,
  listProjectAssets,
  pickAssetFile,
} from '@/services/project';
import { useDeckStore } from '@/stores/deckStore';

/** 资源管理：清理未引用图片、检查缺失图片并重新链接 */
export function ResourceManagerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const project = useDeckStore((state) => state.project);
  const markdown = useDeckStore((state) => state.markdown);
  const layout = useDeckStore((state) => state.layout);
  const [assets, setAssets] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const references = useMemo(
    () => collectImageReferences(markdown, layout),
    [markdown, layout],
  );

  const reload = useCallback(async () => {
    const current = useDeckStore.getState().project;
    if (!current) {
      setAssets([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setAssets(await listProjectAssets(current.dir, current.assetsDir));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setMessage(null);
    setError(null);
    void reload();
  }, [open, reload]);

  const analysis = useMemo(
    () => (project ? analyzeAssets(project.assetsDir, assets, references) : { unused: [], missing: [] }),
    [project, assets, references],
  );

  if (!open) return null;

  const cleanUnused = async () => {
    const current = useDeckStore.getState().project;
    if (!current || analysis.unused.length === 0) return;
    const confirmed = await confirmAction(
      t('resources.cleanConfirm', { count: analysis.unused.length }),
      t('resources.cleanUnused'),
    );
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const deleted = await cleanUnusedProjectAssets(current.dir, current.assetsDir, references);
      setMessage(t('resources.cleanDone', { count: deleted.length }));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const relink = async (missingSrc: string) => {
    const current = useDeckStore.getState().project;
    if (!current) return;
    try {
      const picked = await pickAssetFile();
      if (!picked) return;
      setBusy(true);
      setError(null);
      const newSrc = await importProjectAssetFile(current.dir, current.assetsDir, picked);
      useDeckStore.getState().replaceImageSource(missingSrc, newSrc);
      setMessage(t('resources.relinkDone', { from: missingSrc, to: newSrc }));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="file-dialog-backdrop" onClick={onClose}>
      <div
        className="deck-dialog resource-dialog"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="deck-dialog-head">
          <strong>{t('resources.title')}</strong>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="deck-dialog-body">
          {!project ? (
            <p className="deck-dialog-hint">{t('resources.openFirst')}</p>
          ) : (
            <>
              <div className="resource-summary">
                <span>{t('resources.assetDir', { dir: project.assetsDir })}</span>
                <span>{t('resources.assetsCount', { count: assets.length })}</span>
                <span>{t('resources.refsCount', { count: references.length })}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void reload()}
                  disabled={loading || busy}
                >
                  {loading ? t('resources.loading') : t('resources.refresh')}
                </button>
              </div>

              <section className="resource-section">
                <div className="resource-section-head">
                  <strong>{t('resources.unusedTitle', { count: analysis.unused.length })}</strong>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy || analysis.unused.length === 0}
                    onClick={() => void cleanUnused()}
                  >
                    {t('resources.cleanUnused')}
                  </button>
                </div>
                {analysis.unused.length === 0 ? (
                  <div className="resource-empty">{t('resources.unusedEmpty')}</div>
                ) : (
                  <ul className="resource-list">
                    {analysis.unused.map((file) => (
                      <li key={file}>{file}</li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="resource-section">
                <div className="resource-section-head">
                  <strong>{t('resources.missingTitle', { count: analysis.missing.length })}</strong>
                </div>
                {analysis.missing.length === 0 ? (
                  <div className="resource-empty">{t('resources.missingEmpty')}</div>
                ) : (
                  <ul className="resource-list">
                    {analysis.missing.map((src) => (
                      <li key={src} className="resource-missing-row">
                        <span className="resource-missing-src">{src}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => void relink(src)}
                        >
                          {t('resources.relink')}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              {message && <div className="deck-dialog-success">{message}</div>}
              {error && <div className="deck-dialog-error">{error}</div>}
            </>
          )}
        </div>
        <div className="deck-dialog-foot">
          <span className="deck-dialog-hint">{t('resources.hint')}</span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
