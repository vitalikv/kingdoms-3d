import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // В автономной сборке Chromium запускает оба воркера из Blob через file://.
  worker: { format: 'iife' },
  build: {
    target: 'es2022',
    modulePreload: false,
    chunkSizeWarningLimit: 650,
  },
});
