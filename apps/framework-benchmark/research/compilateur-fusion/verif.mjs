// Compare la référence et la page fondue : DOM complet, adresses, registre, puis chaque interaction.
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { join, resolve } from 'node:path';
import { plancher } from './plugin.mjs';
const app = resolve('apps/framework-benchmark'),
  configFile = join(app, 'vite.config.mjs'),
  lib = (p) => resolve(courante, 'libs', p);
let courante;
const racine = resolve(process.env.RACINE ?? 'tmp/perf-lab/roots/w1-avant');
const extra = process.argv.slice(2);
async function serve(label, flags, racineV = racine) {
  courante = racineV;
  const outDir = resolve('tmp/perf-lab/plancher/verif-dist', label);
  await build({
    configFile,
    logLevel: 'error',
    plugins: [plancher([...flags, 'verif'], racineV)],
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
      outDir,
      emptyOutDir: true,
      minify: false,
      rolldownOptions: { input: { p: join(app, 'craft-page/index.html') } },
    },
  });
  const s = await preview({ configFile, logLevel: 'error', build: { outDir } });
  return {
    url: `http://127.0.0.1:${s.httpServer.address().port}/craft-page/?scale=1`,
    close: () => new Promise((d) => s.httpServer.close(d)),
  };
}
const steps = [
  ...[
    'toggle-one',
    'counter',
    'filter',
    'filter',
    'sort',
    'sort',
    'tab',
    'tab',
    'theme',
    'theme',
  ].map((a) => [a, (p) => p.evaluate((n) => window.__bench.run(n), a)]),
  ['menu', (p) => p.click('[data-craft-name=userMenuToggle]')],
  ['cloche', (p) => p.click('[data-craft-name=bell]')],
  ['chercher', (p) => p.fill('[data-craft-name=searchInput]', 'ada')],
  ['effacer', (p) => p.click('.search [data-craft-name=iconPress]')],
  ['fichiers', (p) => p.click('.tabs__list button:nth-child(2)')],
  ['notes', (p) => p.click('.tabs__list button:nth-child(3)')],
  ['tableau', (p) => p.click('.tabs__list button:nth-child(1)')],
  ['trier', (p) => p.click('.sort-header__btn >> nth=3')],
  ['voir', (p) => p.click('tr[data-person] >> nth=2 >> [title=View]')],
  ['etoile', (p) => p.click('tr[data-person] >> nth=1 >> [title=Star]')],
  ['aimer', (p) => p.click('.card >> nth=1 >> text=Like')],
  ['epingler', (p) => p.click('.card >> nth=2 >> .btn--ghost')],
  ['cocher', (p) => p.click('.card >> nth=0 >> input')],
  ['champ', (p) => p.fill('[data-craft-name=fieldText] >> nth=0', '')],
  ['zone', (p) => p.fill('[data-craft-name=fieldTextarea] >> nth=0', 'abc')],
  [
    'choix',
    (p) =>
      p.selectOption('[data-craft-name=fieldSelect] >> nth=0', { index: 1 }),
  ],
  ['case', (p) => p.click('[data-craft-name=fieldCheck] >> nth=0')],
  ['puce', (p) => p.click('[data-craft-name=chip] >> nth=2')],
  ['densite', (p) => p.click('.toolbar >> text=Density')],
  ['remise', (p) => p.click('.toolbar >> text=Reset')],
  ['remount', (p) => p.evaluate(() => window.__bench.run('remount'))],
];
const browser = await chromium.launch();
async function trace(url) {
  const page = await browser.newPage();
  const errors = [];
  page.setDefaultTimeout(4000);
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  await page.goto(url);
  try {
    await page.waitForFunction(
      () => Number.isFinite(window.__bench?.bootstrapMs),
      undefined,
      { timeout: 5000 },
    );
  } catch {
    console.log(errors[0]);
    process.exit(1);
  }
  const read = () =>
    page.evaluate(() => ({
      ...window.__verif(),
      dom: window.__bench.snapshot(),
    }));
  const all = [['mount', await read()]];
  for (const [name, act] of steps) {
    try {
      await act(page);
    } catch (e) {
      errors.push(name + ': ' + e.message.slice(0, 200));
    }
    await page.waitForTimeout(20);
    all.push([name, await read()]);
  }
  await page.close();
  return { all, errors };
}
const servers = [
  await serve('ref', []),
  process.env.APRES
    ? await serve('apres', [], resolve(process.env.APRES))
    : await serve('compile', ['compile', ...extra]),
];
const [ref, got] = await Promise.all(servers.map((s) => trace(s.url)));
console.log('erreurs', ref.errors.slice(0, 3), got.errors.slice(0, 3));
let bad = 0;
const count = (l) => {
  const m = new Map();
  for (const x of l) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
ref.all.forEach(([step, r], i) => {
  const g = got.all[i][1];
  const same = r.dom === g.dom,
    n = Math.max(r.out.length, g.out.length);
  let diff = 0,
    shown = 0;
  for (let k = 0; k < n; k++)
    if (r.out[k] !== g.out[k]) {
      diff++;
      if (bad < 1 && shown++ < 6)
        console.log('  -', r.out[k], '\n  +', g.out[k]);
    }
  const R = count(r.effects),
    G = count(g.effects),
    extraE = [...G].filter(([k, v]) => (R.get(k) ?? 0) < v);
  if (diff || extraE.length) {
    if (bad < 1) {
      console.log(
        '  effets en trop',
        extraE.map((x) => x[0]),
      );
      console.log(
        '  ref',
        r.effects.filter((x) => /SearchBox|Bell/.test(x)).slice(0, 12),
      );
    }
    bad++;
  }
  if (!same) bad++;
  console.log(
    step.padEnd(11),
    same ? 'DOM ok' : 'DOM DIFF',
    `éléments ${r.out.length}/${g.out.length}, écarts ${diff}`,
    `effets ${r.effects.length}/${g.effects.length}, inconnus ${extraE.length}`,
  );
});
await browser.close();
for (const s of servers) await s.close();
console.log(bad ? 'ÉCHEC' : 'TOUT IDENTIQUE');
