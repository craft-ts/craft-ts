/// <reference types="vite/client" />
// The Vite configuration of the exported Effect demo (`craft-ts-demo-effect`):
// the release copies it there as `vite.config.ts`. The workspace one resolves
// the packages from their sources.
import { defineConfig } from 'vite';
import { craftStyle } from '@craft-ts/style/vite';

export default defineConfig({
  plugins: [craftStyle()],
  server: {
    port: 4201,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
