import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  test: {
    name: 'advent-01-redux-tree-view',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
