import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        art: resolve(import.meta.dirname, 'art.html'),
        space: resolve(import.meta.dirname, 'space.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
