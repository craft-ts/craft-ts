/// <reference types="vite/client" />
import { defineConfig } from 'vite';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { craftStyle } from '@craft-ts/style/vite';

/**
 * The preview harness: every component of the package in a browser, light and
 * dark, to be compared with the mock-up. Not shipped.
 */
const root = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(root, '../..');

export default defineConfig({
  root,
  cacheDir: path.resolve(workspace, 'node_modules/.vite/libs/docs-ui-preview'),
  plugins: [
    craftStyle({
      include: [
        path.resolve(workspace, 'libs/component/src'),
        path.resolve(workspace, 'libs/ui/src'),
      ],
      alias: {
        '@craft-ts/style': path.resolve(workspace, 'libs/style/src/index.ts'),
        '@craft-ts/core/testing': path.resolve(
          workspace,
          'libs/core/src/testing.ts',
        ),
        '@craft-ts/core/devtools': path.resolve(
          workspace,
          'libs/core/src/devtools.ts',
        ),
        '@craft-ts/core/internal': path.resolve(
          workspace,
          'libs/core/src/internal.ts',
        ),
        '@craft-ts/core/server': path.resolve(
          workspace,
          'libs/core/src/server.ts',
        ),
        '@craft-ts/core': path.resolve(workspace, 'libs/core/src/index.ts'),
        '@craft-ts/component/style': path.resolve(
          workspace,
          'libs/component/src/style.ts',
        ),
        '@craft-ts/component': path.resolve(
          workspace,
          'libs/component/src/index.ts',
        ),
        '@craft-ts/ui/style': path.resolve(workspace, 'libs/ui/src/style.ts'),
      },
    }),
  ],
  server: {
    port: 4410,
    forwardConsole: true,
    fs: { allow: [workspace] },
  },
  resolve: {
    mainFields: ['module', 'browser', 'jsnext:main', 'jsnext'],
    // The workspace sources, longest specifier first: an alias matches by prefix.
    alias: [
      {
        find: '@craft-ts/style/vite',
        replacement: path.resolve(workspace, 'libs/style/src/plugin/vite.ts'),
      },
      {
        find: '@craft-ts/style',
        replacement: path.resolve(workspace, 'libs/style/src/index.ts'),
      },
      {
        find: '@craft-ts/component/style',
        replacement: path.resolve(workspace, 'libs/component/src/style.ts'),
      },
      {
        find: '@craft-ts/component',
        replacement: path.resolve(workspace, 'libs/component/src/index.ts'),
      },
      {
        find: '@craft-ts/core',
        replacement: path.resolve(workspace, 'libs/core/src/index.ts'),
      },
      {
        find: '@craft-ts/ui/style',
        replacement: path.resolve(workspace, 'libs/ui/src/style.ts'),
      },
      {
        find: '@craft-ts/ui',
        replacement: path.resolve(workspace, 'libs/ui/src/index.ts'),
      },
      {
        find: '@craft-ts/docs-ui',
        replacement: path.resolve(workspace, 'libs/docs-ui/src/index.ts'),
      },
    ],
  },
  esbuild: {
    tsconfigRaw: {
      compilerOptions: {
        experimentalDecorators: true,
        useDefineForClassFields: false,
      },
    },
  },
});
