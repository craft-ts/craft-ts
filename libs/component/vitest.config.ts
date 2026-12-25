/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

/** The second engine's own specs: only `vitest.direct.config.ts` runs them. */
export const directEngineSpecs = 'src/lib/render/direct/**';

export default defineConfig({
  root: path.dirname(fileURLToPath(import.meta.url)),
  cacheDir: '../../node_modules/.vite/libs/component',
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
      // The internal components' sheets are written with the style vocabulary.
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
    name: 'craft-ts-component',
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts', 'security/**/*.spec.ts'],
    exclude: [
      directEngineSpecs,
      ...(process.env.CRAFT_RELEASE_SKIP_SECURITY_TESTS
        ? ['security/**/*.spec.ts']
        : []),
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
