import { defineConfig } from 'vitest/config';
import * as path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  root,
  resolve: {
    alias: {
      '@craft-ts/core/testing': path.join(root, 'libs/core/src/testing.ts'),
      '@craft-ts/core/devtools': path.join(root, 'libs/core/src/devtools.ts'),
      '@craft-ts/core/internal': path.join(root, 'libs/core/src/internal.ts'),
      '@craft-ts/core/server': path.join(root, 'libs/core/src/server.ts'),
      '@craft-ts/core': path.join(root, 'libs/core/src/index.ts'),
      '@craft-ts/component': path.join(root, 'libs/component/src/index.ts'),
      '@craft-ts/style': path.join(root, 'libs/style/src/index.ts'),
      'test-type': path.join(root, 'libs/test-type/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['libs/style/**/*.spec.ts'],
    reporters: ['default'],
  },
});
