import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(root, '../..');

export default defineConfig(() => ({
  root,
  cacheDir: '../../node_modules/.vite/apps/docs',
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
      '@craft-ts/component/testing': path.join(
        workspaceRoot,
        'libs/component/testing/public-api.ts',
      ),
      '@craft-ts/component': path.join(
        workspaceRoot,
        'libs/component/src/index.ts',
      ),
      '@craft-ts/stream': path.join(workspaceRoot, 'libs/stream/src/index.ts'),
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
      '@craft-ts/ai/style': path.join(workspaceRoot, 'libs/ai/src/style.ts'),
      '@craft-ts/ai': path.join(workspaceRoot, 'libs/ai/src/index.ts'),
      // Longest specifier first: a Vite alias key matches by prefix, so a bare
      // '@craft-ts/style' placed above would swallow '/vite' and '-testing'.
      '@craft-ts/style/vite': path.join(
        workspaceRoot,
        'libs/style/src/plugin/vite.ts',
      ),
      '@craft-ts/style-testing': path.join(
        workspaceRoot,
        'libs/style-testing/src/index.ts',
      ),
      '@craft-ts/style': path.join(workspaceRoot, 'libs/style/src/index.ts'),
      '@craft-ts/i18n/testing': path.join(
        workspaceRoot,
        'libs/i18n/src/testing.ts',
      ),
      '@craft-ts/i18n': path.join(workspaceRoot, 'libs/i18n/src/index.ts'),
      '@craft-ts/deploy-alchemy': path.join(
        workspaceRoot,
        'libs/deploy-alchemy/src/index.ts',
      ),
      '@craft-ts/deploy': path.join(workspaceRoot, 'libs/deploy/src/index.ts'),
      '@craft-ts/dev-tools/testing': path.join(
        workspaceRoot,
        'libs/dev-tools/src/testing.ts',
      ),
      '@craft-ts/dev-tools/architecture-graph': path.join(
        workspaceRoot,
        'libs/dev-tools/src/scripts/architecture-graph.ts',
      ),
      '@craft-ts/dev-tools/dependency-graph': path.join(
        workspaceRoot,
        'libs/dev-tools/src/scripts/dependency-graph.ts',
      ),
      '@craft-ts/dev-tools/contrast': path.join(
        workspaceRoot,
        'libs/dev-tools/src/scripts/contrast.ts',
      ),
      '@craft-ts/dev-tools': path.join(
        workspaceRoot,
        'libs/dev-tools/src/index.ts',
      ),
      'test-type': path.join(workspaceRoot, 'libs/test-type/src/index.ts'),
    },
  },
  test: {
    name: 'docs',
    watch: false,
    // Executable documentation snippets pull source from several workspace
    // libraries into each worker. Keep parallelism bounded and leave enough
    // heap for each worker to avoid Node's default ~4 GB ceiling.
    maxWorkers: 2,
    globals: true,
    environment: 'node',
    include: ['tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../coverage/apps/docs',
      provider: 'v8' as const,
    },
  },
}));
