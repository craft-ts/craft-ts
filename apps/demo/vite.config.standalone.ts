/// <reference types="vite/client" />
import { defineConfig } from 'vite';
import { resolve as resolvePath } from 'node:path';
import { craftStyle } from '@craft-ts/style/vite';
import { craftTextLoaderPlugin } from './vite-text-loader-plugin.mjs';

export default defineConfig({
  plugins: [
    craftTextLoaderPlugin(),
    craftStyle({
      // The design system and the AI overlay ship their sheets as `*.style.js`
      // in node_modules, which the walk of the project never enters.
      include: ['@craft-ts/ui', '@craft-ts/ai'],
      alias: {
        '@craft-ts/style': resolvePath(
          import.meta.dirname,
          'node_modules/@craft-ts/style/src/index.js',
        ),
      },
    }),
  ],
  server: {
    port: 4200,
  },
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  esbuild: {
    tsconfigRaw: {
      compilerOptions: {
        experimentalDecorators: true,
        useDefineForClassFields: false,
      },
    },
  },
});
