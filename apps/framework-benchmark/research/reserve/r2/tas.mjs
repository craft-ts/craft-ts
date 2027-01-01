#!/usr/bin/env node
// R2 : tas avec une vue en réserve, aux points que `page-lab.mjs` ne relève pas.
//   node apps/framework-benchmark/research/reserve/r2/tas.mjs <nom de la série>
// Une page neuve par relevé, deux ramasse-miettes, puis `Runtime.getHeapUsage`.
// Sauvegarde au fil de l'eau dans tmp/reserve-r2/tas-<nom>.json ; une relance
// ne refait que les relevés manquants. Effacer le fichier pour repartir.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { action, depot, ouvrir, servir } from '../commun.mjs';

const REPETITIONS = 5;
const POINTS = {
  montage: [],
  tab: ['tab'],
  'tab-back': ['tab', 'tab'],
  filter: ['filter'],
};

const nom = process.argv[2];
if (!nom) throw new Error('usage : tas.mjs <nom de la série>');
const travail = join(depot, 'tmp/reserve-r2/tas');
const fichier = resolve(depot, `tmp/reserve-r2/tas-${nom}.json`);
await mkdir(dirname(fichier), { recursive: true });
let releves = {};
try {
  releves = JSON.parse(await readFile(fichier, 'utf8'));
} catch (erreur) {
  if (erreur.code !== 'ENOENT') throw erreur;
}

const racine = (dossier) => join(depot, 'tmp/reserve-r2/racines', dossier);
const racines = {
  craft: racine('main'),
  'craft-aa': racine('main'),
  sans: racine('branche'),
  reserve: racine('candidate'),
  'reserve-v1': racine('v1'),
};
const serveurs = {};
const browser = await chromium.launch({
  headless: true,
  args: ['--js-flags=--expose-gc'],
});
try {
  for (const [variante, dossier] of Object.entries(racines))
    serveurs[variante] = await servir(dossier, join(travail, 'dist', variante));
  for (let rang = 0; rang < REPETITIONS; rang++)
    for (const [point, gestes] of Object.entries(POINTS))
      for (const variante of Object.keys(racines)) {
        const liste = ((releves[variante] ??= {})[point] ??= []);
        if (liste[rang] !== undefined) continue;
        const { context, page, erreurs } = await ouvrir(
          browser,
          serveurs[variante].url,
        );
        for (const geste of gestes) await action(page, geste);
        const cdp = await context.newCDPSession(page);
        await cdp.send('HeapProfiler.collectGarbage');
        await cdp.send('HeapProfiler.collectGarbage');
        const { usedSize } = await cdp.send('Runtime.getHeapUsage');
        if (erreurs.length)
          throw new Error(`${variante} ${point} : ${erreurs}`);
        liste[rang] = usedSize / 1024 / 1024;
        await context.close();
        await writeFile(fichier, JSON.stringify(releves, null, 2) + '\n');
      }
} finally {
  await browser.close();
  for (const serveur of Object.values(serveurs)) await serveur.close();
}

const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
console.table(
  Object.fromEntries(
    Object.entries(releves).map(([variante, points]) => [
      variante,
      Object.fromEntries(
        Object.entries(points).map(([p, v]) => [p, median(v).toFixed(2)]),
      ),
    ]),
  ),
);
