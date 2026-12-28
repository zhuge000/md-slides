import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/i18n';
import {
  clearRecentMarkdownFiles,
  getRecentMarkdownFiles,
  listProjectDirectory,
  type DirListing,
} from '@/services/project';

interface OpenMarkdownDialogProps {
  open: boolean;
  /** 初始目录或文件路径（上次打开位置） */
  initialPath: string | null;
  onCancel: () => void;
  onOpen: (path: string) => void;
}

/**
 * 应用内 Markdown 文件选择器：从上次打开的目录开始浏览，
 * 只显示子文件夹与 .md / .markdown 文件。
 */
export function OpenMarkdownDialog({
  open,
  initialPath,
  onCancel,
  onOpen,
}: OpenMarkdownDialogProps) {
  const { t } = useI18n();
  const [listing, setListing] = useState<DirListing | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);

  const load = useCallback(async (path: string | null) => {
    setLoading(true);
    setError(null);
    setSelected(null);
    try {
      const data = await listProjectDirectory(path);
      setListing(data);
    } catch (loadError) {
      if (path) {
        // 上次记录的目录可能已被删除/移动，回退到主目录
        try {
          const home = await listProjectDirectory(null);
          setListing(home);
          return;
        } catch {
          // 继续展示原始错误
        }
      }
      setListing(null);
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setRecent(getRecentMarkdownFiles());
    void load(initialPath);
  }, [open, initialPath, load]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      } else if (event.key === 'Enter' && selected) {
        event.preventDefault();
        onOpen(selected);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, selected, onCancel, onOpen]);

  if (!open) return null;

  return (
    <div
      className="file-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="file-dialog" role="dialog" aria-modal="true" aria-label={t('dialog.openMdTitle')}>
        <div className="file-dialog-head">
          <span className="file-dialog-title">{t('dialog.openMdTitle')}</span>
        </div>
        <div className="file-dialog-path">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={!listing?.parent || loading}
            onClick={() => {
              if (listing?.parent) void load(listing.parent);
            }}
          >
            {t('dialog.up')}
          </button>
          <span className="file-dialog-current" title={listing?.dir ?? ''}>
            {listing?.dir ?? t('dialog.loading')}
          </span>
        </div>
        {recent.length > 0 && (
          <div className="file-dialog-recent">
            <div className="file-dialog-recent-head">
              <span>{t('dialog.recentTitle')}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  clearRecentMarkdownFiles();
                  setRecent([]);
                }}
              >
                {t('dialog.clearRecent')}
              </button>
            </div>
            <div className="file-dialog-recent-list">
              {recent.map((path) => (
                <button
                  key={path}
                  type="button"
                  className="file-row"
                  title={path}
                  onClick={() => onOpen(path)}
                >
                  <span className="file-row-badge md">MD</span>
                  <span className="file-row-name">
                    <span className="file-row-name-main">{path.split(/[\\/]/).pop() ?? path}</span>
                    <span className="file-row-path">{path}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="file-dialog-list">
          {loading && <div className="file-dialog-empty">{t('dialog.loadingDir')}</div>}
          {!loading && error && (
            <div className="file-dialog-empty file-dialog-error">{error}</div>
          )}
          {!loading && !error && listing && listing.entries.length === 0 && (
            <div className="file-dialog-empty">{t('dialog.emptyDir')}</div>
          )}
          {!loading &&
            !error &&
            listing?.entries.map((entry) => (
              <button
                key={entry.path}
                type="button"
                className={
                  selected === entry.path ? 'file-row file-row-selected' : 'file-row'
                }
                onClick={() => {
                  if (entry.isDir) void load(entry.path);
                  else setSelected(entry.path);
                }}
                onDoubleClick={() => {
                  if (!entry.isDir) onOpen(entry.path);
                }}
              >
                <span className={entry.isDir ? 'file-row-badge dir' : 'file-row-badge md'}>
                  {entry.isDir ? 'DIR' : 'MD'}
                </span>
                <span className="file-row-name">{entry.name}</span>
                {entry.isDir && <span className="file-row-kind">{t('dialog.folder')}</span>}
              </button>
            ))}
        </div>
        <div className="file-dialog-foot">
          <span className="file-dialog-hint">{t('dialog.hint')}</span>
          <div className="file-dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!selected}
              onClick={() => {
                if (selected) onOpen(selected);
              }}
            >
              {t('common.open')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
