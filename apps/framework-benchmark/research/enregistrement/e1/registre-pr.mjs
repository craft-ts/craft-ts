#!/usr/bin/env node
// Coordinateur : la page « Commandes » construite sur plusieurs racines de
// bibliothèques (les sources de `main`, celles d'une branche), sans façade ni
// enregistreur. Sert à mesurer un correctif écrit dans `libs/`.
//   RACINES="main=tmp/a,copie=tmp/a,correctif=tmp/b" PASSES=15 N=200 \
//     NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... node \
//     apps/framework-benchmark/research/enregistrement/e1/registre-pr.mjs
// Chaque racine porte `libs/core/src`, `libs/component/src`, `libs/style/src`.
// `CHARGES` : chargements neufs par passe et par variante ; la passe retient
// leur médiane (1 par défaut).
// Écrit `registre-pr-n<N>.json` sous `OUTPUT` (`tmp/enregistrement/e1/registre`).
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import {
  productionOnly,
  requireProduction,
} from '../../../production-only.mjs';
import { commandes, here, repo, tmp } from './commun.mjs';

requireProduction();
const PASSES = Number(process.env.PASSES ?? 15);
const N = Number(process.env.N ?? 200);
const CHARGES = Number(process.env.CHARGES ?? 1);
const output = resolve(repo, process.env.OUTPUT ?? join(tmp, 'registre'));
await mkdir(output, { recursive: true });
const racines = (process.env.RACINES ?? '').split(',').map((entry) => {
  const [label, root] = entry.split('=');
  return { label, root: resolve(repo, root) };
});
if (racines.some(({ label, root }) => !label || !root))
  throw new Error('RACINES="nom=racine,..."');

const servers = [];
async function construire({ label, root }) {
  const pageRoot = join(tmp, 'page');
  await mkdir(pageRoot, { recursive: true });
  for (const file of ['main.ts', 'index.html'])
    await copyFile(join(here, 'page', `${file}.txt`), join(pageRoot, file));
  const lib = (path) => join(root, 'libs', path);
  const outDir = join(tmp, 'dist', `registre-pr-${label}`);
  await build({
    configFile: false,
    root: pageRoot,
    logLevel: 'error',
    plugins: [productionOnly()],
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
    build: { outDir, emptyOutDir: true, minify: 'oxc' },
  });
  const server = await preview({
    configFile: false,
    root: pageRoot,
    logLevel: 'error',
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0 },
  });
  servers.push(server);
  return {
    label,
    url: `http://127.0.0.1:${server.httpServer.address().port}/`,
  };
}

/** Dans la page, avant l'application : la même préparation que `mesure.mjs`. */
function preparerPage({ jeux, lignes }) {
  window.fetch = async (input) => {
    const url = new URL(
      input instanceof Request ? input.url : input,
      location.href,
    );
    return new Response(jeux[url.searchParams.get('etat')], {
      headers: { 'content-type': 'application/json' },
    });
  };
  window.__quand = (pret, agir = () => undefined) =>
    new Promise((done) => {
      const observer = new MutationObserver(() => finir());
      const finir = () => {
        if (!pret()) return false;
        observer.disconnect();
        const hauteur = document.body.offsetHeight;
        done(performance.now() + hauteur * 0);
        return true;
      };
      observer.observe(document, { childList: true, subtree: true });
      agir();
      finir();
    });
  window.__liste = window.__quand(
    () => document.getElementsByClassName('ligne').length === lignes,
  );
}

const browser = await chromium.launch();
async function relever(variante) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  await page.addInitScript(preparerPage, {
    jeux: {
      ouvertes: JSON.stringify(commandes('ouvertes', N)),
      closes: JSON.stringify(commandes('closes', N)),
    },
    lignes: N,
  });
  await page.goto(`${variante.url}?n=${N}`);
  const temps = await page.evaluate(async (n) => {
    const affichee = await window.__liste;
    const script = performance
      .getEntriesByType('resource')
      .find((entry) => entry.name.endsWith('.js'));
    const clic = (nom) => () =>
      document.querySelector(`[data-craft-name="${nom}"]`).click();
    const peint = () =>
      new Promise((done) => requestAnimationFrame(() => setTimeout(done, 50)));
    const duree = async (pret, agir) => {
      await peint();
      const debut = performance.now();
      return (await window.__quand(pret, agir)) - debut;
    };
    const demarrage = affichee - script.responseEnd;
    const brouillon = await duree(
      () => document.querySelectorAll('.brouillon li').length === n,
      clic('nav-brouillon'),
    );
    const retour = await duree(
      () =>
        !document.querySelector('.brouillon') &&
        document.getElementsByClassName('ligne').length === n,
      clic('nav-commandes'),
    );
    return { demarrage, brouillon, retour, dom: document.body.innerHTML };
  }, N);
  if (errors.length) throw new Error(`${variante.label} : ${errors[0]}`);
  await context.close();
  return temps;
}

const mediane = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

try {
  const variantes = [];
  for (const racine of racines) variantes.push(await construire(racine));
  const brut = [];
  const doms = new Set();
  for (let passe = 0; passe < PASSES; passe++) {
    const ordre = passe % 2 ? [...variantes].reverse() : variantes;
    for (const variante of ordre) {
      const charges = [];
      for (let charge = 0; charge < CHARGES; charge++) {
        const { dom, ...temps } = await relever(variante);
        doms.add(dom);
        charges.push(temps);
      }
      brut.push({
        passe,
        variante: variante.label,
        ...Object.fromEntries(
          ['demarrage', 'brouillon', 'retour'].map((key) => [
            key,
            mediane(charges.map((temps) => temps[key])),
          ]),
        ),
        charges,
      });
    }
    console.log(`passe ${passe + 1}/${PASSES}`);
  }
  const medianes = {};
  for (const { label } of variantes) {
    const rows = brut.filter((row) => row.variante === label);
    medianes[label] = Object.fromEntries(
      ['demarrage', 'brouillon', 'retour'].map((key) => [
        key,
        Math.round(mediane(rows.map((row) => row[key])) * 10) / 10,
      ]),
    );
  }
  await writeFile(
    join(output, `registre-pr-n${N}${CHARGES > 1 ? `-c${CHARGES}` : ''}.json`),
    JSON.stringify(
      {
        passes: PASSES,
        charges: CHARGES,
        n: N,
        navigateur: browser.version(),
        domsDistincts: doms.size,
        medianes,
        brut,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`DOM distincts à la fin du parcours : ${doms.size}`);
  for (const [label, row] of Object.entries(medianes))
    console.log(label.padEnd(12), JSON.stringify(row));
} finally {
  await browser.close();
  for (const server of servers)
    await new Promise((done) => server.httpServer.close(done));
}
