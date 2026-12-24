import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { plancher } from './plugin.mjs';
const R = resolve('tmp/perf-lab/roots/w1-avant'),
  lib = (p) => R + '/libs/' + p;
const compteur = {
  name: 'c',
  enforce: 'pre',
  transform(code, id) {
    if (!id.split('?')[0].endsWith('/interpreter/component-rendered-node.ts'))
      return null;
    return {
      map: null,
      code: code.replace(
        '    this.component = component;\n',
        '    this.component = component;\n    ((globalThis as any).__noms ??= []).push((component as any)[CRAFT_COMPONENT].name);\n',
      ),
    };
  },
};
const s = await createServer({
  configFile: 'apps/framework-benchmark/vite.config.mjs',
  logLevel: 'error',
  plugins: [compteur, plancher([], R)],
  define: { __PRUDENT__: 'false' },
  cacheDir: resolve('tmp/perf-lab/plancher/.vite-page'),
  server: { port: 0, host: '127.0.0.1' },
  resolve: {
    alias: {
      '@craft-ts/core/testing': lib('core/src/testing.ts'),
      '@craft-ts/core/devtools': lib('core/src/devtools.ts'),
      '@craft-ts/core/internal': lib('core/src/internal.ts'),
      '@craft-ts/core': lib('core/src/index.ts'),
      '@craft-ts/component': lib('component/src/index.ts'),
      '@craft-ts/style': lib('style/src/index.ts'),
    },
  },
});
await s.listen();
const b = await chromium.launch(),
  p = await b.newPage();
await p.goto(
  `http://127.0.0.1:${s.httpServer.address().port}/craft-page/index.html?scale=1`,
);
await p.waitForFunction(
  () => Number.isFinite(window.__bench?.bootstrapMs),
  undefined,
  { timeout: 40000 },
);
const n = await p.evaluate(() => globalThis.__noms);
console.log(n.length);
writeFileSync(
  'tmp/perf-lab/plancher/instances-page.json',
  JSON.stringify({ '/': n }),
);
await b.close();
await s.close();
