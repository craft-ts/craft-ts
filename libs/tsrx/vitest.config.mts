import * as path from 'node:path';
import { defineConfig } from 'vitest/config';

const root = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  root,
  test: {
    // graph.spec.ts démarre le compilateur et son mappeur : lent en CI chargée.
    testTimeout: 30_000,
    globals: true,
    environment: 'node',
    include: ['libs/tsrx/src/**/*.spec.ts'],
    reporters: ['default'],
  },
});
