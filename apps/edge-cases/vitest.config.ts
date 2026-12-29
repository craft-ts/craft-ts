/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(root, '../..');
const lib = (file: string) => path.join(workspaceRoot, file);

export default defineConfig({
  root,
  cacheDir: '../../node_modules/.vite/apps/edge-cases-test',
  plugins: [],
  resolve: {
    tsconfigPaths: true,
    alias: {
      '@craft-ts/core/testing': lib('libs/core/src/testing.ts'),
      '@craft-ts/core/devtools': lib('libs/core/src/devtools.ts'),
      '@craft-ts/core/internal': lib('libs/core/src/internal.ts'),
      '@craft-ts/core/server': lib('libs/core/src/server.ts'),
      '@craft-ts/core': lib('libs/core/src/index.ts'),
      '@craft-ts/component/testing': lib(
        'libs/component/testing/public-api.ts',
      ),
      '@craft-ts/component': lib('libs/component/src/index.ts'),
      'test-type': lib('libs/test-type/src/index.ts'),
    },
  },
  test: {
    name: 'edge-cases',
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    reporters: ['default'],
  },
});
