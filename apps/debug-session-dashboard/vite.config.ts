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
  cacheDir: '../../node_modules/.vite/apps/debug-session-dashboard',
  plugins: [
    craftStyle({
      // The Herbier sheets live in libs/ui; the framework's own components
      // (AI overlay, pending indicator) in libs/component.
      include: [
        path.resolve(root, '../../libs/component/src'),
        path.resolve(root, '../../libs/ai/src'),
        path.resolve(root, '../../libs/ui/src'),
      ],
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
        '@craft-ts/ui/style': path.resolve(root, '../../libs/ui/src/style.ts'),
        // Before the package itself: an alias matches by prefix.
        '@craft-ts/component/style': path.resolve(
          root,
          '../../libs/component/src/style.ts',
        ),
        '@craft-ts/session-trace': path.resolve(
          root,
          '../../packages/session-trace/src/index.ts',
        ),
        '@craft-ts/ai/style': path.resolve(root, '../../libs/ai/src/style.ts'),
        '@craft-ts/ai': path.resolve(root, '../../libs/ai/src/index.ts'),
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
    alias: {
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
      '@craft-ts/stream': path.resolve(root, '../../libs/stream/src/index.ts'),
      '@craft-ts/ui/style': path.resolve(root, '../../libs/ui/src/style.ts'),
      '@craft-ts/ui': path.resolve(root, '../../libs/ui/src/index.ts'),
      '@craft-ts/component/style': path.resolve(
        root,
        '../../libs/component/src/style.ts',
      ),
      '@craft-ts/session-trace': path.resolve(
        root,
        '../../packages/session-trace/src/index.ts',
      ),
      '@craft-ts/ai/style': path.resolve(root, '../../libs/ai/src/style.ts'),
      '@craft-ts/ai': path.resolve(root, '../../libs/ai/src/index.ts'),
      '@craft-ts/component': path.resolve(
        root,
        '../../libs/component/src/index.ts',
      ),
      '@craft-ts/style': path.resolve(root, '../../libs/style/src/index.ts'),
      '@craft-ts/i18n': path.resolve(root, '../../libs/i18n/src/index.ts'),
    },
  },
  server: {
    port: Number(process.env['CRAFT_DASHBOARD_PORT'] ?? '4210'),
    strictPort: true,
    fs: { allow: [path.resolve(root, '../..')] },
  },
  build: craftProductionBuildOptions(
    path.resolve(root, '../../dist/apps/debug-session-dashboard'),
  ),
});
