import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  build: { outDir: '../../out/renderer', emptyOutDir: true, target: 'chrome130', chunkSizeWarningLimit: 4000 },
  test: { root: '.', include: ['src/core/**/*.test.ts'] },
} as any);
