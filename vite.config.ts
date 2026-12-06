import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react()],
  server: { allowedHosts: true },
  base: command === 'build' || isPreview ? '/glyphind/' : '/',
}));
