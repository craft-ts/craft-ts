/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { craftTextLoaderPlugin } from '../../tools/vite-text-loader-plugin.mjs';
import { behaviorProofReporter } from '../../libs/dev-tools/src/scripts/behavior-proof-index.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(root, '../..');

export default defineConfig({
  root,
  cacheDir: '../../node_modules/.vite/apps/demo-effect-test',
  plugins: [craftTextLoaderPlugin()],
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
      '@craft-ts/component': path.join(
        workspaceRoot,
        'libs/component/src/index.ts',
      ),
      'test-type': path.join(workspaceRoot, 'libs/test-type/src/index.ts'),
    },
  },
  test: {
    name: 'demo-effect',
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    // Each passing test leaves the fingerprint of what it exercised in
    // .craft/behavior-proofs.json, which the architecture suite reads.
    setupFiles: [
      path.join(workspaceRoot, 'libs/core/src/behavior-proofs.vitest-setup.ts'),
    ],
    reporters: ['default', behaviorProofReporter({ rootDir: root })],
  },
});
