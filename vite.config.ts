import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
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
});
