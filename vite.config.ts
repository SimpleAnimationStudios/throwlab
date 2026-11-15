import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative by default (works for `npm run dev`, `serve dist`, file hosting at any path).
  // GitHub Pages: VITE_BASE=/throwlab/ npm run build
  base: process.env.VITE_BASE || './',
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any);
