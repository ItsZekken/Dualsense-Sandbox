import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

function resolveBasePath(command: 'build' | 'serve'): string {
  const raw = process.env.VITE_BASE_PATH?.trim();
  if (raw) {
    const normalized = raw.replace(/\/+$/, '') + '/';
    return normalized.startsWith('/') || normalized.startsWith('./')
      ? normalized
      : `/${normalized}`;
  }
  return command === 'build' ? './' : '/';
}

export default defineConfig(({ command }) => ({
  base: resolveBasePath(command),
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@shared': path.resolve(import.meta.dirname, 'src/shared'),
      '@experiences': path.resolve(import.meta.dirname, 'src/experiences'),
      '@shell': path.resolve(import.meta.dirname, 'src/shell'),
    },
  },
  build: {
    target: 'es2022',
  },
}));
