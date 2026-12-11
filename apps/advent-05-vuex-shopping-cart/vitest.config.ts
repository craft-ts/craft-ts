import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  test: {
    name: 'advent-05-vuex-shopping-cart',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
