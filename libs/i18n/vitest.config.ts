/// <reference types="vitest" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/libs/i18n',
  resolve: {
    alias: {
      '@craft-ts/core': fileURLToPath(
        new URL('../core/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    name: 'craft-ts-i18n',
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
