import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  test: {
    name: 'advent-04-xstate-undo-redo',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
