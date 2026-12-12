import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  test: {
    name: 'advent-06-mst-boxes-patch-sync',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
