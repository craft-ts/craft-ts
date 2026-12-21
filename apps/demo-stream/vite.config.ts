/// <reference types="vite/client" />
import { defineConfig } from 'vite';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { craftProductionBuildOptions } from '../../tools/vite-production-options.mjs';
import { craftStyle } from '../../libs/style/src/plugin/vite.ts';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  cacheDir: '../../node_modules/.vite/apps/demo-stream',
  plugins: [
    craftStyle({
      include: [path.resolve(root, '../../libs/component/src')],
      alias: {
        '@craft-ts/style': path.resolve(root, '../../libs/style/src/index.ts'),
        '@craft-ts/core/testing': path.resolve(
          root,
          '../../libs/core/src/testing.ts',
        ),
        '@craft-ts/core/devtools': path.resolve(
          root,
          '../../libs/core/src/devtools.ts',
        ),
        '@craft-ts/core/internal': path.resolve(
          root,
          '../../libs/core/src/internal.ts',
        ),
        '@craft-ts/core/server': path.resolve(
          root,
          '../../libs/core/src/server.ts',
        ),
        '@craft-ts/core': path.resolve(root, '../../libs/core/src/index.ts'),
        '@craft-ts/component': path.resolve(
          root,
          '../../libs/component/src/index.ts',
        ),
      },
    }),
    nxReadySignal(),
  ],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    port: 4210,
    forwardConsole: true,
    fs: { allow: [path.resolve(root, '../..')] },
  },
  build: craftProductionBuildOptions(
    path.resolve(root, '../../dist/apps/demo-stream'),
  ),
});
