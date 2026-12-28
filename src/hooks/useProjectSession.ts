import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collectLocalImageRefs,
  projectAssetRelativePath,
  resolveProjectAssetSrc,
} from '@/services/assets';
import { onProjectFileChanged, readProjectAssetDataUrl } from '@/services/project';
import { isTauri } from '@/services/tauri';
import { decodeAssetUriPath } from '@/core/paths';
import { useDeckStore } from '@/stores/deckStore';

/** 已读取的 data URL 缓存：切换文稿后无需重复走 IPC */
const dataUrlCache = new Map<string, string>();
const cacheKey = (dir: string, relative: string) => `${dir}\u0000${relative}`;

/**
 * 项目会话桥接：监听外部文件变化、窗口失焦时刷新保存，
 * 并返回按当前项目目录解析图片路径的函数。
 *
 * 图片主路径：把项目内图片预先读成 data URL（走 project_read_asset_data_url）。
 * asset:// 协议在 Windows 上受 canonicalize 的 \\?\ 前缀、动态 scope 与 WebView2
 * 版本差异影响，只作为兜底地址；加载失败时再按相对路径补读一次。
 */
export function useProjectSession(): (src: string) => string {
  const projectDir = useDeckStore((state) => state.project?.dir ?? null);
  const markdown = useDeckStore((state) => state.markdown);
  const dataUrlsRef = useRef<Map<string, string>>(new Map());
  const [cacheVersion, setCacheVersion] = useState(0);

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

  // 项目目录或 Markdown 内容变化后补齐图片 data URL；命中缓存时不触发重渲染
  useEffect(() => {
    if (!projectDir || !isTauri()) {
      if (dataUrlsRef.current.size > 0) {
        dataUrlsRef.current = new Map();
        setCacheVersion((version) => version + 1);
      }
      return;
    }
    let disposed = false;
    const refs = collectLocalImageRefs(markdown);
    const pending = refs.filter((relative) => !dataUrlCache.has(cacheKey(projectDir, relative)));
    const publish = () => {
      if (disposed) return;
      const next = new Map<string, string>();
      for (const relative of refs) {
        const value = dataUrlCache.get(cacheKey(projectDir, relative));
        if (value) next.set(relative, value);
      }
      const current = dataUrlsRef.current;
      const changed =
        next.size !== current.size || [...next].some(([key, value]) => current.get(key) !== value);
      if (!changed) return;
      dataUrlsRef.current = next;
      setCacheVersion((version) => version + 1);
    };
    publish();
    if (pending.length === 0) return () => { disposed = true; };
    void Promise.all(
      pending.map(async (relative) => {
        try {
          const url = await readProjectAssetDataUrl(projectDir, relative);
          dataUrlCache.set(cacheKey(projectDir, relative), url);
        } catch {
          // 文件不存在或格式不支持时留给 asset 协议兜底
        }
      }),
    ).then(publish);
    return () => { disposed = true; };
  }, [projectDir, markdown]);

  // asset 协议加载失败时改用项目内资源 data URL，兼容中文路径与 WebView2 差异
  useEffect(() => {
    if (!projectDir || !isTauri()) return;
    const retried = new WeakSet<HTMLImageElement>();
    const handleImageError = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement) || retried.has(target)) return;
      const src = target.getAttribute('src') ?? '';
      const relative = projectAssetRelativePath(projectDir, src);
      if (!relative) return;
      retried.add(target);
      void readProjectAssetDataUrl(projectDir, relative)
        .then((dataUrl) => {
          if (!target.isConnected) return;
          dataUrlCache.set(cacheKey(projectDir, relative), dataUrl);
          target.src = dataUrl;
        })
        .catch(() => undefined);
    };
    document.addEventListener('error', handleImageError, true);
    return () => document.removeEventListener('error', handleImageError, true);
  }, [projectDir]);

  return useCallback(
    (src: string) => {
      const relative = decodeAssetUriPath(src);
      return dataUrlsRef.current.get(relative) ?? resolveProjectAssetSrc(projectDir, relative);
    },
    // cacheVersion 用于改变函数身份，让块 HTML 缓存随 data URL 就绪而失效
    [projectDir, cacheVersion],
  );
}
