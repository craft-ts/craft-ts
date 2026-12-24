import { defineConfig } from 'vitest/config';
import * as path from 'node:path';
import component from '../component/vitest.config.ts';

const root = import.meta.dirname;

/** The specs of the compiler, on the aliases of the renderer they compare with. */
export default defineConfig({
  root,
  cacheDir: '../../node_modules/.vite/libs/compiler',
  resolve: component.resolve,
  test: {
    ...component.test,
    name: 'craft-ts-compiler',
    include: ['src/**/*.spec.ts'],
    exclude: [],
    reporters: ['default'],
  },
  server: { fs: { allow: [path.resolve(root, '../..')] } },
});
