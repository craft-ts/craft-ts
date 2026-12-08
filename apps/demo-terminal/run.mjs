// Runs the terminal demo from its TypeScript source, with Vite's module
// runner and the workspace's source aliases (no build step).
import { fileURLToPath } from 'node:url';
import * as path from 'node:path';
import { createServer, createServerModuleRunner } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(here, '../..');
const lib = (name) => path.join(workspace, `libs/${name}/src/index.ts`);

const server = await createServer({
  configFile: false,
  root: here,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
  resolve: {
    alias: {
      '@craft-ts/core/testing': lib('core', 'src/testing.ts'),
      '@craft-ts/core/devtools': lib('core', 'src/devtools.ts'),
      '@craft-ts/core/internal': lib('core', 'src/internal.ts'),
      '@craft-ts/core': lib('core'),
      '@craft-ts/component': lib('component'),
      '@craft-ts/effect': lib('effect'),
      '@craft-ts/style': lib('style'),
    },
  },
});
const runner = createServerModuleRunner(server.environments.ssr, {
  hmr: false,
});
await runner.import(path.join(here, 'src/main.ts'));
