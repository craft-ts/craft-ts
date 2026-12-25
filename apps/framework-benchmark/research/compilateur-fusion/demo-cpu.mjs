// Instructions CPU de deux routes d'apps/demo : chargement, puis retour sur la route par le routeur.
//   DEMO="avant=tmp/perf-lab/roots/w1-avant,aa=tmp/perf-lab/roots/w1-avant,apres=…" DEMO_ROUNDS=5 PROFIL=1 node tmp/perf-lab/demo-cpu.mjs
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve, join } from 'node:path';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
if (process.env.NODE_ENV !== 'production')
  throw new Error('NODE_ENV=production obligatoire');
const base = process.cwd(),
  out = resolve(process.env.DEMO_OUTPUT ?? 'tmp/perf-lab/demo-cpu');
mkdirSync(out, { recursive: true });
const variants = (
  process.env.DEMO ??
  'avant=tmp/perf-lab/roots/w1-avant,aa=tmp/perf-lab/roots/w1-avant'
)
  .split(',')
  .map((v) => {
    const [label, root] = v.split('=');
    return { label, root: resolve(root) };
  });
const routes = (process.env.ROUTES ?? '/counter,/herbier').split(','),
  rounds = Number(process.env.DEMO_ROUNDS ?? 5),
  profil = !!process.env.PROFIL;
for (const v of variants) {
  const app = join(v.root, 'apps/demo'),
    configFile = join(app, 'vite.config.ts'),
    outDir = join(out, 'dist', v.label);
  process.chdir(v.root);
  if (!(process.env.SANS_BUILD && existsSync(join(outDir, 'index.html'))))
    await build({
      configFile,
      logLevel: 'error',
      build: {
        outDir,
        emptyOutDir: true,
        ...(profil ? { minify: false } : {}),
      },
    });
  const page0 = readFileSync(join(outDir, 'index.html'), 'utf8');
  if (!page0.includes('src="/assets/'))
    throw new Error('construction inattendue');
  writeFileSync(
    join(outDir, 'vide.html'),
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>vide</title></head><body></body></html>',
  );
  writeFileSync(
    join(outDir, 'sansjs.html'),
    page0
      .replace(/<script type="module"[^>]*><\/script>/g, '')
      .replace(/<link rel="modulepreload"[^>]*>/g, ''),
  );
  v.outDir = outDir;
  v.server = await preview({
    configFile,
    logLevel: 'error',
    build: { outDir },
    preview: { port: 0, host: '127.0.0.1' },
  });
  v.url = `http://127.0.0.1:${v.server.httpServer.address().port}`;
}
process.chdir(base);
const counter = spawn('python3', [
  '-I',
  resolve('apps/framework-benchmark/cpu-lab.py'),
]);
const answers = createInterface({ input: counter.stdout })[
  Symbol.asyncIterator
]();
const instr = async (pid) => {
  counter.stdin.write(`${pid}\n`);
  return Number((await answers.next()).value.split(' ')[0]) / 1e6;
};
const args = [
  '--js-flags=--single-threaded --expose-gc --initial-old-space-size=1024',
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
];
const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((d) =>
        setTimeout(
          () => requestAnimationFrame(() => requestAnimationFrame(d)),
          400,
        ),
      ),
  );
const shown = (page) =>
  page.evaluate(() => document.body.innerHTML.replace(/\d{4,}/g, '#'));
const go = (page, n) =>
  page.evaluate(
    (k) =>
      new Promise((d) => {
        addEventListener('popstate', () => setTimeout(d, 250), { once: true });
        history.go(k);
      }),
    n,
  );
async function one(v, route) {
  const browser = await chromium.launch({ args });
  try {
    const page = await browser.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Une page sans icône échoue ici : seul le processus de rendu compte.
    await page.goto(v.url + '/favicon.ico').catch(() => undefined);
    const cdp = await browser.newBrowserCDPSession();
    const pidOf = async () =>
      (await cdp.send('SystemInfo.getProcessInfo')).processInfo
        .filter((p) => p.type === 'renderer')
        .sort((a, b) => b.cpuTime - a.cpuTime)[0].id;
    const pid = await pidOf();
    const r = {};
    let prof;
    if (profil) {
      prof = await page.context().newCDPSession(page);
      await prof.send('Profiler.enable');
      await prof.send('Profiler.setSamplingInterval', { interval: 100 });
      await prof.send('Profiler.start');
    }
    let b = await instr(pid);
    await page.goto(v.url + route);
    await settle(page);
    r.load = (await instr(pid)) - b;
    if (profil) r.profLoad = (await prof.send('Profiler.stop')).profile;
    if ((await pidOf()) !== pid) throw new Error('changement de processus');
    r.dom = await shown(page);
    r.elements = await page.evaluate(
      () => document.querySelectorAll('*').length,
    );
    // Une autre route par un lien de l'app, puis retour : tout le contenu de la route est remonté.
    const other = '/state-machine';
    await page.evaluate(
      ([p]) => {
        history.pushState(history.state, '', p);
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      },
      [other],
    );
    await settle(page);
    r.quitte = (await shown(page)) !== r.dom;
    for (let i = 0; i < 3; i++) {
      await go(page, -1);
      await go(page, 1);
    }
    await page.evaluate(() => globalThis.gc());
    if (profil) await prof.send('Profiler.start');
    b = await instr(pid);
    for (let i = 0; i < 5; i++) {
      await go(page, -1);
      await go(page, 1);
    }
    r.nav = ((await instr(pid)) - b) / 5;
    if (profil) r.profNav = (await prof.send('Profiler.stop')).profile;
    await go(page, -1);
    await settle(page);
    r.revenu = (await shown(page)) === r.dom;
    r.poids = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((e) => /\.(js|css)$/.test(e.name))
        .map((e) => new URL(e.name).pathname),
    );
    // Interaction courante : +1 sur le compteur, changement d'onglet sur l'herbier.
    const cible =
      route === '/counter'
        ? page
            .locator('main button, button')
            .filter({ hasText: /^\s*(\+|\+1|Add|Increment)/i })
            .first()
        : page.locator('[role=tab]');
    const agir = async (i) =>
      (route === '/counter' ? cible : cible.nth(i % 2)).evaluate((b) =>
        b.click(),
      );
    const avant = await shown(page);
    await agir(1);
    await settle(page);
    r.agit =
      (await shown(page)) !== avant ||
      ((await page.evaluate(
        () => document.querySelector('main')?.textContent,
      )) !== undefined &&
        route === '/counter');
    for (let i = 0; i < 40; i++) await agir(i);
    await settle(page);
    await page.evaluate(() => globalThis.gc());
    if (profil) await prof.send('Profiler.start');
    b = await instr(pid);
    for (let i = 0; i < 40; i++) await agir(i);
    await settle(page);
    r.action = ((await instr(pid)) - b) / 40;
    if (profil) r.profAction = (await prof.send('Profiler.stop')).profile;
    r.errors = errors;
    return r;
  } finally {
    await browser.close();
  }
}
async function base1(v, fichier) {
  const browser = await chromium.launch({ args });
  try {
    const page = await browser.newPage();
    // Une page sans icône échoue ici : seul le processus de rendu compte.
    await page.goto(v.url + '/favicon.ico').catch(() => undefined);
    const cdp = await browser.newBrowserCDPSession(),
      pid = (await cdp.send('SystemInfo.getProcessInfo')).processInfo
        .filter((p) => p.type === 'renderer')
        .sort((a, b) => b.cpuTime - a.cpuTime)[0].id;
    const b = await instr(pid);
    await page.goto(v.url + fichier);
    await settle(page);
    return (await instr(pid)) - b;
  } finally {
    await browser.close();
  }
}
const med = (l) => [...l].sort((a, b) => a - b)[l.length >> 1],
  data = {};
for (let i = 0; i < rounds; i++)
  for (const route of routes)
    for (const v of i % 2 ? [...variants].reverse() : variants)
      ((data[route] ??= {})[v.label] ??= []).push(await one(v, route));
{
  const v = variants[0];
  for (const f of ['/vide.html', '/sansjs.html']) {
    const l = [];
    for (let i = 0; i < 3; i++) l.push(await base1(v, f));
    console.log('base', f, med(l).toFixed(1));
  }
  for (const route of routes) {
    const l = data[route][v.label][0].poids,
      t = (e) =>
        l
          .filter((f) => f.endsWith(e))
          .map((f) => readFileSync(join(v.outDir, f)));
    for (const e of ['.js', '.css']) {
      const c = t(e);
      console.log(
        'poids',
        route,
        e,
        c.length,
        'fichiers',
        (c.reduce((n, x) => n + x.length, 0) / 1000).toFixed(0),
        'ko, gzip',
        (c.reduce((n, x) => n + gzipSync(x).length, 0) / 1000).toFixed(0),
        'ko',
      );
    }
  }
}
for (const route of routes) {
  const ref = data[route][variants[0].label];
  for (const v of variants) {
    const d = data[route][v.label],
      f = (k) =>
        `${med(d.map((x) => x[k])).toFixed(1)} (${((med(d.map((x) => x[k])) / med(ref.map((x) => x[k])) - 1) * 100).toFixed(1)} %)`;
    console.log(
      route,
      v.label.padEnd(6),
      'chargement',
      f('load'),
      'aller-retour',
      f('nav'),
      'interaction',
      f('action'),
      d[0].agit,
      'éléments',
      d[0].elements,
      'DOM',
      d.every((x) => x.dom === ref[0].dom) ? 'ok' : 'DIFF',
      'quitte',
      d[0].quitte,
      'revenu',
      d[0].revenu,
      d[0].errors[0] ?? '',
    );
  }
}
if (profil) {
  const v = variants[0],
    cache = new Map();
  const zone = (cf) => {
    if (!cf.url.startsWith('http'))
      return cf.functionName === '(garbage collector)'
        ? 'ramasse-miettes'
        : cf.functionName === '(idle)'
          ? null
          : cf.functionName === '(program)'
            ? 'navigateur (style, affichage, réseau)'
            : 'natif V8/DOM';
    const f = join(v.outDir, new URL(cf.url).pathname);
    if (!existsSync(f) || !f.endsWith('.js')) return 'autre';
    if (!cache.has(f)) {
      let cur = 'autre';
      cache.set(
        f,
        readFileSync(f, 'utf8')
          .split('\n')
          .map((l) => {
            const m = l.match(/^\s*\/\/#region (.*)/);
            if (m) cur = m[1];
            return cur;
          }),
      );
    }
    const p = cache.get(f)[cf.lineNumber] ?? 'autre';
    const m = p.match(
      /(libs\/[^/]+|apps\/demo|node_modules\/(?:@[^/]+\/)?[^/]+)/,
    );
    const w = m ? m[1] : 'autre';
    if (w === 'libs/core') {
      const n = p.split('/').pop();
      return (
        'core:' +
        (/replay|debug-session|dev-tools|snapshot|trace|monitoring|behavior/.test(
          n,
        )
          ? 'rejeu/sessions/outils'
          : /registry/.test(n)
            ? 'registre'
            : /rout|scroll|view-transition|a11y|navigation|path-params|query-params/.test(
                  n,
                )
              ? 'routeur'
              : /injector|compat|service|with-providers|app-config|use\./.test(
                    n,
                  ) || /craft-service\//.test(p)
                ? 'injection'
                : /state|signal|computed|effect|reactive|yieldable|gen|program|resource|query|mutation|source|method/.test(
                      n,
                    )
                  ? 'état et générateurs'
                  : 'reste (' + n + ')')
      );
    }
    return w === 'libs/component'
      ? /render|vnode|element/.test(p)
        ? 'component : rendu'
        : 'component : autre'
      : w;
  };
  for (const route of routes)
    for (const k of ['profLoad', 'profNav', 'profAction']) {
      const z = {};
      let t = 0;
      for (const r of data[route][v.label]) {
        const n = new Map(r[k].nodes.map((x) => [x.id, x.callFrame]));
        r[k].samples.forEach((s, i) => {
          const q = zone(n.get(s));
          if (!q) return;
          z[q] = (z[q] ?? 0) + r[k].timeDeltas[i];
          t += r[k].timeDeltas[i];
        });
      }
      const h = {};
      for (const r of data[route][v.label]) {
        const n = new Map(r[k].nodes.map((x) => [x.id, x.callFrame]));
        r[k].samples.forEach((s, i) => {
          const c = n.get(s);
          if (c.functionName !== '(idle)') {
            const q =
              c.functionName +
              '@' +
              c.url.split('/').pop() +
              ':' +
              c.lineNumber;
            h[q] = (h[q] ?? 0) + r[k].timeDeltas[i];
          }
        });
      }
      console.log(
        '  fonctions',
        k,
        Object.entries(h)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([a, b]) => `${a} ${((b / t) * 100).toFixed(1)}`)
          .join(' | '),
      );
      console.log(
        route,
        k,
        Object.entries(z)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 16)
          .map(([a, b]) => `${a} ${((b / t) * 100).toFixed(0)} %`)
          .join(' | '),
      );
    }
}
for (const route of routes)
  for (const l in data[route])
    for (const r of data[route][l]) {
      delete r.dom;
      delete r.profLoad;
      delete r.profNav;
      delete r.profAction;
    }
writeFileSync(join(out, 'report.json'), JSON.stringify(data, null, 1));
counter.kill();
for (const v of variants)
  await new Promise((d) => v.server.httpServer.close(d));
