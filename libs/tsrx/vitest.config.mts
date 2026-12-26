import * as path from 'node:path';
import { defineConfig } from 'vitest/config';

const root = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  root,
  test: {
    globals: true,
    environment: 'node',
    include: ['libs/tsrx/src/**/*.spec.ts'],
    reporters: ['default'],
  },
});
