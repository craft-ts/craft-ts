/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

export default defineConfig({
  root: path.dirname(fileURLToPath(import.meta.url)),
  cacheDir: '../../node_modules/.vite/libs/browser',
  plugins: [],
  resolve: {
    tsconfigPaths: true,
    alias: {
      '@craft-ts/core/testing': path.join(
        workspaceRoot,
        'libs/core/src/testing.ts',
      ),
      '@craft-ts/core/devtools': path.join(
        workspaceRoot,
        'libs/core/src/devtools.ts',
      ),
      '@craft-ts/core/internal': path.join(
        workspaceRoot,
        'libs/core/src/internal.ts',
      ),
      '@craft-ts/core/server': path.join(
        workspaceRoot,
        'libs/core/src/server.ts',
      ),
      '@craft-ts/core': path.join(workspaceRoot, 'libs/core/src/index.ts'),
      '@craft-ts/browser/element': path.join(
        workspaceRoot,
        'libs/browser/src/element.ts',
      ),
      '@craft-ts/browser/testing': path.join(
        workspaceRoot,
        'libs/browser/src/testing.ts',
      ),
      '@craft-ts/browser': path.join(
        workspaceRoot,
        'libs/browser/src/index.ts',
      ),
      '@craft-ts/ai': path.join(workspaceRoot, 'libs/ai/src/index.ts'),
      // Integration specs render a real component (tests only, no runtime dep).
      '@craft-ts/component': path.join(
        workspaceRoot,
        'libs/component/src/index.ts',
      ),
      '@craft-ts/style': path.join(workspaceRoot, 'libs/style/src/index.ts'),
      'test-type': path.join(workspaceRoot, 'libs/test-type/src/index.ts'),
    },
  },
  test: {
    name: 'craft-ts-browser',
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    // Typing-only specs (compiled by tsc, never executed).
    exclude: ['**/*.prototype.spec.ts'],
    reporters: ['default'],
  },
});
