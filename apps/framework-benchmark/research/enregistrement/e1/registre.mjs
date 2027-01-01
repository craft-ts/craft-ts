#!/usr/bin/env node
// Coordinateur : ce que coûte, sur la page « Commandes », le parcours de tous
// les états vivants que fait le registre du cœur à chaque état créé
// (`register`, craft-primitive-registry.ts). Rien ne change sous `libs/` : un
// greffon Vite remplace ce parcours, à la construction, par une forme qui ne
// le fait que si un instantané de rejeu existe. Le résultat de `register` est
// le même : sans instantané, la recherche qui suit ne trouve rien.
//   PASSES=15 N=200 NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... node \
//     apps/framework-benchmark/research/enregistrement/e1/registre.mjs
// Écrit `registre-n<N>.json` sous `OUTPUT` (`tmp/enregistrement/e1/registre`).
import { execFileSync } from 'node:child_process';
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
const output = resolve(repo, process.env.OUTPUT ?? join(tmp, 'registre'));
await mkdir(output, { recursive: true });

const AVANT = `const hasEquivalentLivePrimitive = [...this.entries.keys()].some(
      (candidate) =>
        ɵnormalizePrimitiveAddress(candidate) === normalizedAddress,
    );`;
const APRES = `const hasEquivalentLivePrimitive =
      exactReplayAddress === undefined &&
      this.replaySnapshotValues.size > 0 &&
      [...this.entries.keys()].some(
        (candidate) =>
          ɵnormalizePrimitiveAddress(candidate) === normalizedAddress,
      );`;
let remplacements = 0;
const sansParcours = () => ({
  name: 'registre-sans-parcours',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('libs/core/src/lib/craft-primitive-registry.ts')) return;
    if (!code.includes(AVANT)) throw new Error('registre : parcours absent');
    remplacements++;
    return code.replace(AVANT, () => APRES);
  },
});

const servers = [];
async function construire(label, mode, allege) {
  const pageRoot = join(tmp, 'page');
  await mkdir(pageRoot, { recursive: true });
  for (const file of ['main.ts', 'index.html'])
    await copyFile(join(here, 'page', `${file}.txt`), join(pageRoot, file));
  const root = join(tmp, 'racines', `registre-${mode}`);
  execFileSync(
    process.execPath,
    [join(here, 'prepare.mjs'), root, mode, 'facade'],
    { stdio: 'ignore' },
  );
  const lib = (path) => join(root, 'libs', path);
  const outDir = join(tmp, 'dist', `registre-${label}`);
  await build({
    configFile: false,
    root: pageRoot,
    logLevel: 'error',
    plugins: [productionOnly(), ...(allege ? [sansParcours()] : [])],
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
  const variantes = [
    await construire('complet', 'complet', false),
    await construire('complet-copie', 'complet', false),
    await construire('complet-allege', 'complet', true),
    await construire('rapide', 'rapide', false),
    await construire('rapide-allege', 'rapide', true),
  ];
  if (remplacements !== 2) throw new Error(`remplacements : ${remplacements}`);
  const brut = [];
  const doms = new Set();
  for (let passe = 0; passe < PASSES; passe++) {
    const ordre = passe % 2 ? [...variantes].reverse() : variantes;
    for (const variante of ordre) {
      const { dom, ...temps } = await relever(variante);
      doms.add(dom);
      brut.push({ passe, variante: variante.label, ...temps });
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
    join(output, `registre-n${N}.json`),
    JSON.stringify(
      {
        passes: PASSES,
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
    console.log(label.padEnd(16), JSON.stringify(row));
} finally {
  await browser.close();
  for (const server of servers)
    await new Promise((done) => server.httpServer.close(done));
}
