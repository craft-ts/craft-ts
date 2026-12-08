/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(root, '../..');

export default defineConfig({
  root,
  cacheDir: resolve(
    workspace,
    'node_modules/.vite/packages/devtools-extension-test',
  ),
  resolve: {
    alias: {
      '@craft-ts/core/devtools': resolve(
        workspace,
        'libs/core/src/devtools.ts',
      ),
      '@craft-ts/core/internal': resolve(
        workspace,
        'libs/core/src/internal.ts',
      ),
      '@craft-ts/core/testing': resolve(workspace, 'libs/core/src/testing.ts'),
      '@craft-ts/core': resolve(workspace, 'libs/core/src/index.ts'),
    },
  },
  test: {
    name: 'devtools-extension',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    reporters: ['default'],
  },
});
