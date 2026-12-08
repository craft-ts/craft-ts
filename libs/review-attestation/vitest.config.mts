import { defineConfig } from 'vitest/config';
import * as path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  root,
  resolve: {
    alias: {
      '@craft-ts/style/vite': path.join(root, 'libs/style/src/plugin/vite.ts'),
      '@craft-ts/core/testing': path.join(root, 'libs/core/src/testing.ts'),
      '@craft-ts/core/devtools': path.join(root, 'libs/core/src/devtools.ts'),
      '@craft-ts/core/internal': path.join(root, 'libs/core/src/internal.ts'),
      '@craft-ts/core/server': path.join(root, 'libs/core/src/server.ts'),
      '@craft-ts/core': path.join(root, 'libs/core/src/index.ts'),
      '@craft-ts/ai/style': path.join(root, 'libs/ai/src/style.ts'),
      '@craft-ts/ai': path.join(root, 'libs/ai/src/index.ts'),
      '@craft-ts/component': path.join(root, 'libs/component/src/index.ts'),
      '@craft-ts/style': path.join(root, 'libs/style/src/index.ts'),
      '@craft-ts/style-testing': path.join(
        root,
        'libs/review-attestation/src/index.ts',
      ),
      '@craft-ts/dev-tools/contrast': path.join(
        root,
        'libs/dev-tools/src/scripts/contrast.ts',
      ),
      '@craft-ts/dev-tools/attestation-review': path.join(
        root,
        'libs/dev-tools/src/attestation-review.ts',
      ),
      'test-type': path.join(root, 'libs/test-type/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['libs/review-attestation/src/**/*.spec.ts'],
    // The browser suite is Playwright's, not vitest's: jsdom returns zeroes for
    // every box, so running those files here would pass while proving nothing.
    exclude: ['libs/review-attestation/e2e/**'],
    reporters: ['default'],
  },
});
