import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { craftStyle } from '../../libs/style/src/plugin/vite.ts';

const workspaceRoot = resolve(import.meta.dirname, '../..');

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/advent-07-reatom-issue-search',
  plugins: [
    craftStyle({
      alias: {
        '@craft-ts/style': resolve(workspaceRoot, 'libs/style/src/index.ts'),
      },
    }),
  ],
  resolve: { tsconfigPaths: true },
  server: { port: 4247, strictPort: true, fs: { allow: [workspaceRoot] } },
  preview: { port: 4247, strictPort: true },
  build: {
    outDir: '../../dist/apps/advent-07-reatom-issue-search',
    emptyOutDir: true,
  },
});
