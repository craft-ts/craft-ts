/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir:
    '../../node_modules/.vite/apps/advent-03-effector-chat-architecture',
  plugins: [],
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'advent-03-effector-chat-architecture',
    watch: false,
    globals: true,
    environment: 'node',
    testTimeout: 360_000,
    hookTimeout: 360_000,
    include: ['architecture/**/*.spec.ts'],
    reporters: ['default'],
  },
}));
