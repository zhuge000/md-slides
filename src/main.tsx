import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github.css';
import '@/styles/global.css';
import { App } from '@/app/App';
import { PresenterApp } from '@/features/player/PresenterApp';
import { isTauri } from '@/services/tauri';
import { useDeckStore } from '@/stores/deckStore';

const isPresenterWindow = new URLSearchParams(window.location.search).has('presenter');

// 把旧版本本地存储键一次性迁到新前缀，避免用户设置丢失
try {
  const legacyKeys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    .filter((key): key is string => key !== null && key.startsWith('md-pptx:'));
  for (const key of legacyKeys) {
    const value = localStorage.getItem(key);
    const nextKey = key.replace('md-pptx:', 'md-slides:');
    if (value !== null && localStorage.getItem(nextKey) === null) {
      localStorage.setItem(nextKey, value);
    }
    localStorage.removeItem(key);
  }
} catch {
  // 本地存储不可用时忽略
}

// 在首屏绘制前恢复应用明暗主题，避免闪烁
try {
  if (localStorage.getItem('md-slides:app-theme') === 'dark') {
    document.documentElement.dataset.appTheme = 'dark';
  }
} catch {
  // 本地存储不可用时使用默认明亮主题
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    {isPresenterWindow ? <PresenterApp /> : <App />}
  </StrictMode>,
);

// 开发态自动打开磁盘上的真实示例项目，发布态不加载任何内容
if (import.meta.env.DEV && !isPresenterWindow && isTauri()) {
  const state = useDeckStore.getState();
  if (state.project === null) void state.openMarkdownFile(__DEV_DEMO_PATH__);
}
