import { build } from 'vite';
import { resolve } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { plancher } from './plugin.mjs';
if (process.env.NODE_ENV !== 'production')
  throw new Error('NODE_ENV=production obligatoire');
const R = resolve('tmp/perf-lab/roots/w1-avant'),
  lib = (p) => R + '/libs/' + p,
  app = resolve('apps/framework-benchmark');
for (const [l, page, flags] of [
  ['craft', 'craft-page', []],
  ['compile', 'craft-page', ['compile']],
  ['prudent', 'craft-page', ['compile', 'prudent']],
  ['solid', 'solid-page', []],
]) {
  const r = await build({
    configFile: app + '/vite.config.mjs',
    logLevel: 'error',
    plugins: [plancher(flags, R)],
    define: { __PRUDENT__: String(flags.includes('prudent')) },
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
    build: {
      write: false,
      rolldownOptions: { input: { p: `${app}/${page}/index.html` } },
    },
  });
  const all = new Map(
    [r]
      .flat()
      .flatMap((x) => x.output)
      .filter((o) => o.type === 'chunk')
      .map((o) => [o.fileName, o]),
  );
  const vus = new Set(),
    pile = [
      [...all.values()].find((o) => o.isEntry && o.name === 'p').fileName,
    ];
  while (pile.length) {
    const f = pile.pop();
    if (vus.has(f) || !all.has(f)) continue;
    vus.add(f);
    pile.push(...all.get(f).imports);
  }
  const codes = [...vus].map((f) => all.get(f).code),
    j = { length: codes.reduce((n, c) => n + c.length, 0) };
  const somme = (fn) => ({
    length: codes.reduce((n, c) => n + fn(c).length, 0),
  });
  console.log(
    l,
    vus.size,
    'fichiers',
    'brut',
    (j.length / 1000).toFixed(1),
    'gzip',
    (somme(gzipSync).length / 1000).toFixed(1),
    'brotli',
    (somme(brotliCompressSync).length / 1000).toFixed(1),
    'ko',
  );
}
