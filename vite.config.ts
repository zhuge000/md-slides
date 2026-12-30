import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const devDemoPath = fileURLToPath(new URL('./examples/demo/demo.md', import.meta.url)).replace(/\\/g, '/');
const pdfjsDir = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url));

/** 为 pdf.js 提供本地 CMap 与标准字体资源（开发服务器与打包产物） */
function pdfjsAssetsPlugin(): Plugin {
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        const match = /^\/pdf-assets\/(cmaps|standard_fonts)\/([^/]+)$/.exec(path);
        if (!match) return next();
        const file = join(pdfjsDir, match[1], match[2]);
        if (!existsSync(file)) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    closeBundle() {
      const distDir = fileURLToPath(new URL('./dist', import.meta.url));
      for (const dir of ['cmaps', 'standard_fonts']) {
        cpSync(join(pdfjsDir, dir), join(distDir, 'pdf-assets', dir), { recursive: true, force: true });
      }
    },
  };
}

// Tauri 开发服务器固定端口，避免与其它 Vite 项目冲突
export default defineConfig({
  plugins: [react(), pdfjsAssetsPlugin()],
  clearScreen: false,
  define: {
    __DEV_DEMO_PATH__: JSON.stringify(devDemoPath),
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: {
      // 示例项目与 Rust 侧文件由应用自身监听，不能让 Vite 当成前端模块触发整页刷新
      ignored: ['**/examples/**', '**/src-tauri/**'],
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
