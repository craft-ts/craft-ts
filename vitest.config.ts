/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: workspaceRoot,
  cacheDir: path.join(workspaceRoot, 'node_modules/.vite/craft-ts'),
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
      '@craft-ts/component': path.join(
        workspaceRoot,
        'libs/component/src/index.ts',
      ),
      '@craft-ts/ai/style': path.join(workspaceRoot, 'libs/ai/src/style.ts'),
      '@craft-ts/ai': path.join(workspaceRoot, 'libs/ai/src/index.ts'),
      '@craft-ts/i18n': path.join(workspaceRoot, 'libs/i18n/src/index.ts'),
      '@craft-ts/style': path.join(workspaceRoot, 'libs/style/src/index.ts'),
      'test-type': path.join(workspaceRoot, 'libs/test-type/src/index.ts'),
    },
  },
  esbuild: {
    tsconfigRaw: {
      compilerOptions: {
        experimentalDecorators: true,
        useDefineForClassFields: false,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: [
      'libs/core/src/**/*.spec.ts',
      'libs/component/src/**/*.spec.ts',
      'libs/style-testing/attestation-app/src/ide-links.spec.ts',
      'libs/style-testing/attestation-app/src/folder-layout-tree.spec.ts',
      'libs/style-testing/attestation-app/src/tier-legend.style.spec.ts',
      'tools/**/*.spec.ts',
    ],
    // Specs assert an indicator right after the action; the tiers of smart
    // loading have their own specs, which provide their own timings.
    setupFiles: [
      path.join(
        workspaceRoot,
        'libs/core/src/instant-async-timings.vitest-setup.ts',
      ),
    ],
    reporters: ['default'],
  },
});
