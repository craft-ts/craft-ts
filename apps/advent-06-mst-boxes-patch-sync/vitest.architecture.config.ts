/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir:
    '../../node_modules/.vite/apps/advent-06-mst-boxes-patch-sync-architecture',
  plugins: [],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'advent-06-mst-boxes-patch-sync-architecture',
    watch: false,
    globals: true,
    environment: 'node',
    testTimeout: 360_000,
    hookTimeout: 360_000,
    include: ['architecture/**/*.spec.ts'],
    reporters: ['default'],
  },
}));
