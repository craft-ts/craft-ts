/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/demo-with-server-function-architecture',
  plugins: [],
  resolve: {
    tsconfigPaths: true,
    // tsconfig.json covers `src` only, so its paths miss `architecture/`: without
    // this the suite runs the published `@craft-ts/dev-tools`, not this one.
    alias: [
      {
        find: /^@craft-ts\/dev-tools\/(.+)$/,
        replacement: `${import.meta.dirname}/../../libs/dev-tools/src/scripts/$1.ts`,
      },
    ],
  },
  test: {
    name: 'demo-with-server-function-architecture',
    watch: false,
    globals: true,
    environment: 'node',
    testTimeout: 180_000,
    hookTimeout: 180_000,
    include: ['architecture/**/*.spec.ts'],
  },
}));
