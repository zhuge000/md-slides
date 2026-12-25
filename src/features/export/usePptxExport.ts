import { useCallback, useState } from 'react';
import { useDeckStore } from '@/stores/deckStore';
import { exportDeckToPptx, type ExportResult } from './exportPptx';

export interface PptxExportState {
  running: boolean;
  progress: number;
  message: string;
  result: ExportResult | null;
  error: string | null;
}

const IDLE_STATE: PptxExportState = {
  running: false,
  progress: 0,
  message: '',
  result: null,
  error: null,
};

/** 导出 PPTX 的 UI 状态管理：保存最新 deck → 逐页快照 → 写文件 */
export function usePptxExport() {
  const [state, setState] = useState<PptxExportState>(IDLE_STATE);

  const startExport = useCallback(async () => {
    setState({ running: true, progress: 0, message: '正在准备导出…', result: null, error: null });
    try {
      const store = useDeckStore.getState();
      if (store.project) {
        await store.flushSave();
        if (useDeckStore.getState().dirty) {
          throw new Error('当前项目有未保存的修改，请先处理保存错误后再导出');
        }
      }
      const fresh = useDeckStore.getState();
      const result = await exportDeckToPptx({
        deck: fresh.deck,
        slideSize: fresh.slideSize,
        layout: fresh.layout,
        projectDir: fresh.project?.dir ?? null,
        markdownFile: fresh.project?.markdownFile ?? null,
        theme: fresh.deck.meta.theme,
        font: fresh.deck.meta.font,
        onProgress: (current, total, message) => {
          setState((prev) => ({
            ...prev,
            progress: total > 0 ? Math.min(1, current / total) : 0,
            message,
          }));
        },
      });
      if (!result) {
        setState(IDLE_STATE);
        return;
      }
      setState({
        running: false,
        progress: 1,
        message: '',
        result,
        error: null,
      });
    } catch (error) {
      setState({
        running: false,
        progress: 0,
        message: '',
        result: null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }, []);

  const clearExportNotice = useCallback(() => {
    setState((prev) => ({ ...prev, result: null, error: null }));
  }, []);

  return { ...state, startExport, clearExportNotice };
}
