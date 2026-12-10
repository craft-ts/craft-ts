import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { craftStyle } from '../../libs/style/src/plugin/vite.ts';

const workspaceRoot = resolve(import.meta.dirname, '../..');

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/advent-04-xstate-undo-redo',
  plugins: [
    craftStyle({
      alias: {
        '@craft-ts/style': resolve(workspaceRoot, 'libs/style/src/index.ts'),
      },
    }),
  ],
  resolve: { tsconfigPaths: true },
  server: { port: 4244, strictPort: true, fs: { allow: [workspaceRoot] } },
  preview: { port: 4244, strictPort: true },
  build: {
    outDir: '../../dist/apps/advent-04-xstate-undo-redo',
    emptyOutDir: true,
  },
});
