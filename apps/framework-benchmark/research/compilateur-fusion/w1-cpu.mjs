#!/usr/bin/env node
// CPU instructions (macOS) spent by the renderer process: far less sensitive to
// the load of the machine than milliseconds. The list DOM is compared first;
// page-lab.mjs compares the page DOM.
//
//   CPU_PAGE="craft=craft-page,craft-aa=craft-page,main=craft-page@/libs/root,solid=solid-page"
//   CPU_LIST="craft=craft,craft-aa=craft,main=craft@/libs/root,solid=solid,vanilla=vanilla"
//     the first label is the reference
//   CPU_SCALE=1 CPU_ROWS=5000 CPU_ROUNDS=7 CPU_CHECK=true|only|false
//   CPU_OUTPUT=tmp/perf-lab/cpu
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { plancher } from './plancher/plugin.mjs';
import { compare, median } from '../../apps/framework-benchmark/lab-stats.mjs';
if (process.env.NODE_ENV !== 'production')
  throw new Error('NODE_ENV=production obligatoire');

const app = resolve('apps/framework-benchmark');
const workspace = resolve(app, '../..');
const output = resolve(workspace, process.env.CPU_OUTPUT ?? 'tmp/perf-lab/cpu');
const configFile = join(app, 'vite.config.mjs');
const rounds = Number(process.env.CPU_ROUNDS ?? 7);
const rows = Number(process.env.CPU_ROWS ?? 5000);
const scale = Number(process.env.CPU_SCALE ?? 1);
const checkMode = process.env.CPU_CHECK ?? 'true';

const parse = (text) =>
  text
    .split(',')
    .filter(Boolean)
    .map((spec) => {
      const [left, root] = spec.split('@');
      const [label, right] = left.split('=');
      const [entry, ...flags] = right.split('+');
      return { label, entry, flags, root: root ? resolve(root) : workspace };
    });
// `times` actions are read together: `filter` and `tab` alternate, so it is even.
const suites = [
  {
    name: 'page',
    variants: parse(
      process.env.CPU_PAGE ?? 'craft=craft-page,solid=solid-page',
    ),
    query: `?scale=${scale}`,
    actions: [],
    last: ['remount'],
  },
  {
    name: 'list',
    variants: parse(process.env.CPU_LIST ?? 'craft=craft,solid=solid'),
    query: `?rows=${rows}&indexes=false`,
    actions: ['update-one', 'update-tenth', 'reverse', 'filter'],
    last: [],
  },
].filter((suite) => suite.variants.length);
const times = 12;
const warmup = 6;

async function serve(suite, variant) {
  const lib = (path) => join(variant.root, 'libs', path);
  const outDir = join(output, 'dist', suite.name, variant.label);
  await build({
    configFile,
    logLevel: 'error',
    plugins: [plancher(variant.flags, variant.root)],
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
    define: {
      __PRUDENT__: String(variant.flags.includes('prudent')),
      __LIAISONS__:
        variant.flags.find((f) => /^n\d+$/.test(f))?.slice(1) ?? '0',
      __LIAISON__: JSON.stringify(
        variant.flags.find((f) =>
          ['fleche', 'generateur', 'direct', 'constant'].includes(f),
        ) ?? 'aucune',
      ),
      ...Object.fromEntries(
        [
          'REPLAY',
          'REGISTRY',
          'CONTEXT',
          'PASS',
          'BIND',
          'SCOPE',
          'INPUTS',
          'INJECTOR',
          'RENDER',
          'CLEAN',
          'NODE',
        ].map((n) => [
          `__N_${n}__`,
          String(variant.flags.includes(n.toLowerCase())),
        ]),
      ),
    },
    build: {
      outDir,
      emptyOutDir: true,
      rolldownOptions: {
        input: { [variant.entry]: join(app, variant.entry, 'index.html') },
      },
    },
  });
  const server = await preview({
    configFile,
    logLevel: 'error',
    build: { outDir },
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  return {
    big: variant.flags.includes('big'),
    origin,
    url: `${origin}/${variant.entry}/${suite.query}`,
    close: () => new Promise((done) => server.httpServer.close(done)),
  };
}

const counter = spawn('python3', ['-I', join(app, 'cpu-lab.py')]);
const answers = createInterface({ input: counter.stdout })[
  Symbol.asyncIterator
]();
async function instructions(pid) {
  counter.stdin.write(`${pid}\n`);
  const value = Number((await answers.next()).value.split(' ')[0]);
  assert(value > 0, `no CPU counter for process ${pid}`);
  return value / 1e6;
}
const frames = (page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
const ready = (page) =>
  page.waitForFunction(
    () => Number.isFinite(window.__bench?.bootstrapMs),
    undefined,
    { timeout: 30000 },
  );
const repeat = (page, action, count) =>
  page.evaluate(
    async ([name, n]) => {
      for (let i = 0; i < n; i++) await window.__bench.run(name);
    },
    [action, count],
  );

async function measure(suite, served) {
  // Single-threaded V8: compilation and young garbage collections count, in
  // order. The large initial heap keeps full collections, which fall at random,
  // out of the readings: milliseconds and heap size are read by the other labs.
  const browser = await chromium.launch({
    args: [
      '--js-flags=--single-threaded --expose-gc --initial-old-space-size=1024' +
        (served.big
          ? ' --min-semi-space-size=512 --max-semi-space-size=512'
          : ''),
    ],
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Same origin first: the page then mounts in this very process.
    await page.goto(`${served.origin}/style.css`);
    const cdp = await browser.newBrowserCDPSession();
    const renderer = async () =>
      (await cdp.send('SystemInfo.getProcessInfo')).processInfo
        .filter((process) => process.type === 'renderer')
        .sort((a, b) => b.cpuTime - a.cpuTime)[0].id;
    const pid = await renderer();
    const result = {};
    let before = await instructions(pid);
    await page.goto(served.url);
    await ready(page);
    await frames(page);
    result.load = (await instructions(pid)) - before;
    assert.equal(await renderer(), pid, 'the page changed process');
    for (const action of [...suite.actions, ...suite.last]) {
      await repeat(page, action, warmup);
      await frames(page);
      // Every reading starts from a clean heap, not from the previous garbage.
      await page.evaluate(() => globalThis.gc());
      before = await instructions(pid);
      await repeat(page, action, times);
      await frames(page);
      result[action] = ((await instructions(pid)) - before) / times;
    }
    result.dom = await page.evaluate(() => window.__bench.snapshot());
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await browser.close();
  }
}

/** Octets alloués par remontage : jeune génération assez grande pour qu'aucune collecte ne passe. */
async function bytes(served) {
  const browser = await chromium.launch({
    args: [
      '--js-flags=--single-threaded --expose-gc --min-semi-space-size=1024 --max-semi-space-size=1024 --initial-old-space-size=2048',
    ],
  });
  try {
    const page = await browser.newPage();
    await page.goto(served.url);
    await ready(page);
    const cdp = await page.context().newCDPSession(page);
    const used = async () => (await cdp.send('Runtime.getHeapUsage')).usedSize;
    await repeat(page, 'remount', warmup);
    await page.evaluate(() => globalThis.gc());
    const marks = [await used()];
    for (let i = 0; i < 4; i++) {
      await repeat(page, 'remount', 2);
      marks.push(await used());
    }
    const steps = marks.slice(1).map((v, i) => (v - marks[i]) / 2 / 1e6);
    assert(
      steps.every((v) => v > 0),
      'une collecte est passée',
    );
    return {
      median: median(steps),
      steps,
      liaisons: await page.evaluate(() => window.__liaisons),
    };
  } finally {
    await browser.close();
  }
}

/** What a user sees of the list, after the mount and after each action. */
async function listTrace(browser, url) {
  const page = await browser.newPage();
  await page.goto(url);
  await ready(page);
  const read = () =>
    page.evaluate(() => {
      const root = document.getElementById('mount').cloneNode(true);
      const comments = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
      const found = [];
      while (comments.nextNode()) found.push(comments.currentNode);
      for (const comment of found) comment.remove();
      for (const element of root.querySelectorAll('*'))
        for (const { name } of [...element.attributes])
          if (name.startsWith('data-craft-')) element.removeAttribute(name);
      return root.innerHTML;
    });
  const trace = [['mount', await read()]];
  for (const action of [
    'update-one',
    'update-tenth',
    'reverse',
    'update-one',
    'filter',
    'update-tenth',
    'filter',
    'reverse',
  ]) {
    await repeat(page, action, 1);
    await frames(page);
    trace.push([action, await read()]);
  }
  await page.close();
  return trace;
}

await mkdir(output, { recursive: true });
const report = { rounds, scale, rows, load: [loadavg()], suites: {} };
const closing = [];
try {
  for (const suite of suites) {
    suite.served = new Map();
    for (const variant of suite.variants) {
      const served = await serve(suite, variant);
      closing.push(served.close);
      suite.served.set(variant.label, served);
    }
  }
  const list = suites.find((suite) => suite.name === 'list');
  if (list && checkMode !== 'false') {
    const browser = await chromium.launch();
    let reference;
    for (const [label, { url }] of list.served) {
      const trace = await listTrace(browser, url);
      reference ??= trace;
      trace.forEach(([step, html], index) =>
        assert(
          html === reference[index][1],
          `${label}: list DOM differs after ${step} (${index})\n${reference[index][1].slice(0, 300)}\n${html.slice(0, 300)}`,
        ),
      );
    }
    await browser.close();
    console.log(
      `list of ${rows}: ${list.served.size} variants identical over ${reference.length} snapshots`,
    );
  }
  if (checkMode !== 'only')
    for (const suite of suites) {
      const samples = Object.fromEntries(
        suite.variants.map(({ label }) => [label, []]),
      );
      for (let round = 0; round < rounds; round++) {
        // Each variant goes first in turn, and the direction alternates.
        const turn = suite.variants.map(
          (_, i, all) => all[(i + round) % all.length],
        );
        for (const { label } of round % 2 ? turn.reverse() : turn)
          samples[label].push(await measure(suite, suite.served.get(label)));
      }
      if (process.env.CPU_DOMS)
        await writeFile(
          process.env.CPU_DOMS,
          JSON.stringify(
            Object.fromEntries(
              Object.entries(samples).map(([l, v]) => [l, v[0].dom]),
            ),
          ),
        );
      {
        const ref = JSON.stringify(Object.values(samples)[0][0].dom);
        for (const [l, v] of Object.entries(samples)) {
          console.log(
            l,
            v.every((x) => JSON.stringify(x.dom) === ref)
              ? 'DOM identique'
              : 'DOM DIFFERENT',
          );
          for (const x of v) delete x.dom;
        }
      }
      const columns = ['load', ...suite.actions, ...suite.last];
      const table = Object.fromEntries(
        Object.entries(samples).map(([label, values]) => [
          label,
          Object.fromEntries(
            columns.map((column) => [
              column,
              Number(median(values.map((v) => v[column])).toFixed(1)),
            ]),
          ),
        ]),
      );
      const [reference, ...others] = Object.keys(samples);
      const differences = Object.fromEntries(
        others.map((label) => [
          label,
          Object.fromEntries(
            columns.map((column) => [
              column,
              compare(
                samples[reference].map((v) => v[column]),
                samples[label].map((v) => v[column]),
              ),
            ]),
          ),
        ]),
      );
      const allocated = {};
      if (suite.name === 'page') {
        for (const [label, served] of suite.served) {
          allocated[label] = await bytes(served);
        }
        console.log('Mo alloués par remontage');
        for (const [l, b] of Object.entries(allocated))
          console.log(
            ' ',
            l,
            b.median.toFixed(2),
            `(${b.steps.map((x) => x.toFixed(2)).join(' ')})`,
            b.liaisons ? `liaisons ${b.liaisons}` : '',
          );
      }
      report.suites[suite.name] = { allocated, table, differences, samples };
      console.log(`\n${suite.name}, million instructions, ${rounds} rounds`);
      console.table(table);
      console.log(`difference with ${reference}, 95% interval`);
      console.table(
        Object.fromEntries(
          Object.entries(differences).map(([label, row]) => [
            label,
            Object.fromEntries(
              Object.entries(row).map(([key, value]) => [key, value.text]),
            ),
          ]),
        ),
      );
    }
  report.load.push(loadavg());
  await writeFile(
    join(output, 'report.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
} finally {
  counter.stdin.end();
  for (const close of closing) await close();
}
