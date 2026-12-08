import { defineConfig, type UserConfig } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(root, '../../dist/packages/devtools-extension');

/**
 * The scripts the browser loads on its own. A content script is a classic
 * script and the worker is loaded the same way in Chrome and in Firefox, so
 * each is built alone, as an IIFE with no shared chunk to import.
 */
export const EXTENSION_SCRIPTS = {
  'service-worker': 'src/background/service-worker.ts',
  'content-script': 'src/content/main.ts',
  'page-agent': 'src/page/main.ts',
} as const;

export type ExtensionScript = keyof typeof EXTENSION_SCRIPTS;

const isScript = (name: string | undefined): name is ExtensionScript =>
  name !== undefined && name in EXTENSION_SCRIPTS;

/**
 * Without `CRAFT_EXTENSION_SCRIPT`: the extension pages (DevTools page and
 * panel), one multi-entry ES build that also copies `public/` (manifest and
 * icons). With it: that one script. `scripts/build.mjs` runs all of them.
 */
export default defineConfig((): UserConfig => {
  const script = process.env['CRAFT_EXTENSION_SCRIPT'];
  const shared: UserConfig = {
    root,
    cacheDir: resolve(
      root,
      '../../node_modules/.vite/packages/devtools-extension',
    ),
    // Extension pages are loaded from the extension origin, at its root.
    base: './',
    logLevel: 'warn',
  };
  if (isScript(script)) {
    return {
      ...shared,
      publicDir: false,
      build: {
        outDir,
        emptyOutDir: false,
        copyPublicDir: false,
        minify: false,
        sourcemap: false,
        lib: {
          entry: resolve(root, EXTENSION_SCRIPTS[script]),
          formats: ['iife'],
          name: `CraftDevTools_${script.replace(/-/g, '_')}`,
          fileName: () => `${script}.js`,
        },
      },
    };
  }
  return {
    ...shared,
    publicDir: resolve(root, 'public'),
    build: {
      outDir,
      emptyOutDir: true,
      minify: false,
      sourcemap: false,
      // Extension pages only run in browsers that preload modules natively.
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: {
          devtools: resolve(root, 'devtools.html'),
          panel: resolve(root, 'panel.html'),
        },
      },
    },
  };
});
