/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir:
    '../../node_modules/.vite/apps/advent-05-vuex-shopping-cart-architecture',
  plugins: [],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'advent-05-vuex-shopping-cart-architecture',
    watch: false,
    globals: true,
    environment: 'node',
    testTimeout: 360_000,
    hookTimeout: 360_000,
    include: ['architecture/**/*.spec.ts'],
    reporters: ['default'],
  },
}));
