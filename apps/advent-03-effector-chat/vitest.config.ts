import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: { tsconfigPaths: true },
  test: {
    name: 'advent-03-effector-chat',
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
