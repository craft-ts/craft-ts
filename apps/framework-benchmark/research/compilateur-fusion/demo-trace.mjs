// Répartition du fil principal par trace Chromium (temps CPU propre de chaque événement), version minifiée, sans profileur JS.
process.env.NODE_ENV = 'production';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { chromium } from 'playwright';
const dist = process.argv[2],
  rounds = Number(process.argv[3] ?? 5);
const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
const srv = createServer((q, s) => {
  let f = join(dist, new URL(q.url, 'http://x').pathname);
  if (!existsSync(f) || statSync(f).isDirectory()) f = join(dist, 'index.html');
  s.setHeader('content-type', mime[extname(f)] ?? 'application/octet-stream');
  s.end(readFileSync(f));
});
await new Promise((d) => srv.listen(0, '127.0.0.1', d));
const url = `http://127.0.0.1:${srv.address().port}`;
const settle = (p) =>
  p.evaluate(
    () =>
      new Promise((d) =>
        setTimeout(
          () => requestAnimationFrame(() => requestAnimationFrame(d)),
          400,
        ),
      ),
  );
const go = (p, n) =>
  p.evaluate(
    (k) =>
      new Promise((d) => {
        addEventListener('popstate', () => setTimeout(d, 250), { once: true });
        history.go(k);
      }),
    n,
  );
const poste = (n) =>
  /^(v8\.compile|v8\.parse|V8\.Compile|V8\.Parse|v8\.produce|V8\.Preparse|v8\.wasm)|CompileModule|CompileCode/i.test(
    n,
  )
    ? 'JS : lecture et compilation'
    : /GC|Scaveng|BlinkGC/i.test(n)
      ? 'ramasse-miettes'
      : /^(EvaluateScript|v8\.evaluateModule|FunctionCall|RunMicrotasks|TimerFire|FireAnimationFrame|EventDispatch|v8\.run|V8\.Execute|v8\.callFunction)/.test(
            n,
          )
        ? 'JS : exécution (DOM compris)'
        : /^(UpdateLayoutTree|RecalculateStyles|ScheduleStyle|InvalidateLayout)/.test(
              n,
            )
          ? 'style'
          : /^(Layout|IntersectionObserver|HitTest)/.test(n)
            ? 'mise en page'
            : /ParseAuthorStyleSheet|ParseHTML/.test(n)
              ? 'lecture HTML et CSS'
              : /Paint|Layerize|Commit|UpdateLayer|Composite|Raster|PrePaint/.test(
                    n,
                  )
                ? 'dessin'
                : 'reste navigateur (réseau, tâches)';
const cats = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'v8',
  'disabled-by-default-v8.compile',
  'toplevel',
  'blink',
];
async function trace(cdp, f) {
  const ev = [];
  cdp.on('Tracing.dataCollected', (e) => ev.push(...e.value));
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { includedCategories: cats },
  });
  await f();
  const fin = new Promise((d) => cdp.once('Tracing.tracingComplete', d));
  await cdp.send('Tracing.end');
  await fin;
  cdp.removeAllListeners('Tracing.dataCollected');
  const mains = ev
    .filter((e) => e.name === 'thread_name' && e.args.name === 'CrRendererMain')
    .map((e) => e.pid + ':' + e.tid);
  let best = {},
    tot = 0;
  for (const m of mains) {
    const l = ev
      .filter(
        (e) =>
          e.ph === 'X' && e.pid + ':' + e.tid === m && e.tdur !== undefined,
      )
      .sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const out = {},
      st = [];
    let t = 0;
    for (const e of l) {
      while (st.length && st.at(-1).ts + st.at(-1).dur <= e.ts) st.pop();
      const p = st.at(-1);
      const k = poste(e.name);
      const k2 = k.startsWith('reste') && p ? p.k : k;
      e.k = k2;
      if (p) out[p.k] -= e.tdur;
      else t += e.tdur;
      out[k2] = (out[k2] ?? 0) + e.tdur;
      st.push(e);
    }
    if (t > tot) {
      tot = t;
      best = out;
    }
  }
  return { tot, best };
}
for (const route of ['/counter', '/herbier']) {
  const acc = { chargement: [], 'aller-retour': [] };
  for (let i = 0; i < rounds; i++) {
    const b = await chromium.launch({
      args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
    });
    try {
      const p = await b.newPage();
      // Une page sans icône échoue ici : seul le processus de rendu compte.
      await p.goto(url + '/favicon.ico').catch(() => undefined);
      const cdp = await b.newBrowserCDPSession();
      acc.chargement.push(
        await trace(cdp, async () => {
          await p.goto(url + route);
          await settle(p);
        }),
      );
      await p.evaluate(() => {
        history.pushState(history.state, '', '/state-machine');
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      });
      await settle(p);
      for (let k = 0; k < 3; k++) {
        await go(p, -1);
        await go(p, 1);
      }
      acc['aller-retour'].push(
        await trace(cdp, async () => {
          for (let k = 0; k < 5; k++) {
            await go(p, -1);
            await go(p, 1);
          }
        }),
      );
    } finally {
      await b.close();
    }
  }
  for (const [m, l] of Object.entries(acc)) {
    const keys = new Set(l.flatMap((x) => Object.keys(x.best)));
    const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
    console.log(
      route,
      m,
      [...keys]
        .map((k) => [k, med(l.map((x) => ((x.best[k] ?? 0) / x.tot) * 100))])
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} ${v.toFixed(0)} %`)
        .join(' | '),
    );
  }
}
srv.close();
