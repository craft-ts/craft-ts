import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  test: {
    name: 'advent-07-reatom-issue-search',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
