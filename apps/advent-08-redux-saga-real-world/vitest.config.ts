import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  test: {
    name: 'advent-08-redux-saga-real-world',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
