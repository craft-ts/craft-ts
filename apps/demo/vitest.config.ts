/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { craftTextLoaderPlugin } from '../../tools/vite-text-loader-plugin.mjs';
import { craftTsrx } from '../../libs/tsrx/src/vite.ts';
import { behaviorProofReporter } from '../../libs/dev-tools/src/scripts/behavior-proof-index.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(root, '../..');

export default defineConfig({
  root,
  cacheDir: '../../node_modules/.vite/apps/demo-test',
  plugins: [craftTextLoaderPlugin(), craftTsrx()],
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
      '@craft-ts/ui/style': path.join(workspaceRoot, 'libs/ui/src/style.ts'),
      '@craft-ts/ui': path.join(workspaceRoot, 'libs/ui/src/index.ts'),
      // The subpath first: the bare entry would match it as a prefix.
      '@craft-ts/component/style': path.join(
        workspaceRoot,
        'libs/component/src/style.ts',
      ),
      '@craft-ts/ai/style': path.join(workspaceRoot, 'libs/ai/src/style.ts'),
      '@craft-ts/ai': path.join(workspaceRoot, 'libs/ai/src/index.ts'),
      '@craft-ts/component': path.join(
        workspaceRoot,
        'libs/component/src/index.ts',
      ),

      '@craft-ts/style-testing': path.join(
        workspaceRoot,
        'libs/style-testing/src/index.ts',
      ),
      // More specific first: a bare '@craft-ts/style' alias matches this
      // specifier as a prefix and would swallow it.
      '@craft-ts/style/vite': path.join(
        workspaceRoot,
        'libs/style/src/plugin/vite.ts',
      ),
      '@craft-ts/style': path.join(workspaceRoot, 'libs/style/src/index.ts'),
      // The subpath first: Vite matches aliases in order, and the bare entry
      // below would otherwise swallow it and pull ts-morph into a jsdom run.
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
    name: 'demo',
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    // Each passing test leaves the fingerprint of what it exercised in
    // .craft/behavior-proofs.json, which the architecture suite reads.
    setupFiles: [
      path.join(workspaceRoot, 'libs/core/src/behavior-proofs.vitest-setup.ts'),
      path.join(
        workspaceRoot,
        'libs/core/src/instant-async-timings.vitest-setup.ts',
      ),
    ],
    reporters: process.env['CRAFT_DEMO_AFFECTED_REPORT']
      ? ['default']
      : ['default', behaviorProofReporter({ rootDir: root })],
  },
});
