/**
 * 打包当前项目为 ZIP：Markdown + layout.json + 资源目录全部文件（存储不压缩）。
 */
import { serializeLayout } from '@/core/patch/layout';
import { buildZip, type ZipEntryInput } from '@/core/zip/writeZip';
import {
  listProjectAssets,
  pickZipExportPath,
  readProjectAssetDataUrl,
  writeExportFile,
} from '@/services/project';
import { useDeckStore } from '@/stores/deckStore';
import { dataUrlToBytes } from './binary';
import type { ExportResult } from './exportPptx';

export async function exportProjectZip(): Promise<ExportResult | null> {
  const state = useDeckStore.getState();
  const project = state.project;
  if (!project) throw new Error('请先打开一个 Markdown 文件后再打包项目');

  const stem = project.markdownFile.replace(/\.md$/i, '');
  const targetPath = await pickZipExportPath(`${stem}.zip`);
  if (!targetPath) return null;

  const encoder = new TextEncoder();
  const entries: ZipEntryInput[] = [];
  entries.push({ name: project.markdownFile, data: encoder.encode(state.markdown) });
  entries.push({
    name: project.layoutFile,
    data: encoder.encode(serializeLayout(state.layout)),
  });

  const assets = await listProjectAssets(project.dir, project.assetsDir);
  for (const relative of assets) {
    try {
      const dataUrl = await readProjectAssetDataUrl(project.dir, relative);
      entries.push({ name: relative, data: dataUrlToBytes(dataUrl) });
    } catch {
      // 单个资源读取失败时跳过，避免整个压缩包失败
    }
  }

  const bytes = buildZip(entries);
  await writeExportFile(targetPath, bytes);
  return { path: targetPath, slideCount: state.deck.slides.length, warnings: [] };
}
