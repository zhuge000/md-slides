import { useCallback, useEffect } from 'react';
import { resolveProjectAssetSrc } from '@/services/assets';
import { onProjectFileChanged } from '@/services/project';
import { useDeckStore } from '@/stores/deckStore';

/**
 * 项目会话桥接：监听外部文件变化、窗口失焦时刷新保存，
 * 并返回按当前项目目录解析图片路径的函数。
 */
export function useProjectSession(): (src: string) => string {
  const projectDir = useDeckStore((state) => state.project?.dir ?? null);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;

    onProjectFileChanged((payload) => {
      void useDeckStore.getState().handleFileChanged(payload);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);

    const flush = () => {
      void useDeckStore.getState().flushSave();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return useCallback(
    (src: string) => resolveProjectAssetSrc(projectDir, src),
    [projectDir],
  );
}
