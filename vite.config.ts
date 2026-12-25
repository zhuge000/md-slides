import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const devDemoPath = fileURLToPath(new URL('./examples/demo/demo.md', import.meta.url)).replace(/\\/g, '/');

// Tauri 开发服务器固定端口，避免与其它 Vite 项目冲突
export default defineConfig({
  plugins: [react()],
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
