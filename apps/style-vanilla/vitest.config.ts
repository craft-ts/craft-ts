/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(directory, '../..');
const lib = (name: string, entry = 'src/index.ts') =>
  resolve(workspace, 'libs', name, entry);

export default defineConfig({
  root: directory,
  cacheDir: resolve(workspace, 'node_modules/.vite/apps/style-vanilla-test'),
  resolve: {
    // The packages a non-CraftTS app installs to style and attest. Neither
    // @craft-ts/core nor @craft-ts/component is aliased: an import of either
    // would fail to resolve, which is part of the proof.
    alias: {
      '@craft-ts/style/vite': lib('style', 'src/plugin/vite.ts'),
      '@craft-ts/style-testing': lib('review-attestation'),
      '@craft-ts/style': lib('style'),
      '@craft-ts/attest': lib('attest'),
      '@craft-ts/dev-tools/contrast': lib(
        'dev-tools',
        'src/scripts/contrast.ts',
      ),
    },
  },
  test: {
    name: 'style-vanilla',
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    testTimeout: 60_000,
    reporters: ['default'],
  },
});
