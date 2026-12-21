import { defineConfig } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// An installed app writes `import { craftStyle } from '@craft-ts/style/vite'`.
// Inside the monorepo the config loads before any alias exists, so the plugin
// is reached by path, as the other workspace apps do.
import { craftStyle } from '../../libs/style/src/plugin/vite.ts';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

const directory = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(directory, '../..');

export default defineConfig({
  root: directory,
  cacheDir: resolve(workspace, 'node_modules/.vite/style-vanilla'),
  // No option: the plugin finds every `*.style.ts` under the root and
  // resolves `@craft-ts/style` to the copy it ships with.
  plugins: [craftStyle(), nxReadySignal()],
  resolve: {
    // The only CraftTS package this app imports. Exact match, so that a
    // subpath such as `@craft-ts/style/vite` keeps its own resolution.
    alias: [
      {
        find: /^@craft-ts\/style$/,
        replacement: resolve(workspace, 'libs/style/src/index.ts'),
      },
    ],
  },
  build: {
    outDir: resolve(workspace, 'dist/apps/style-vanilla'),
    emptyOutDir: true,
  },
});
