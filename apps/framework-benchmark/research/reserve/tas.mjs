#!/usr/bin/env node
// Tas avec une vue en réserve, aux points que `page-lab.mjs` ne relève pas.
//   node apps/framework-benchmark/research/reserve/tas.mjs
// Une page neuve par relevé, deux ramasse-miettes, puis `Runtime.getHeapUsage`.
// Sauvegarde au fil de l'eau dans tmp/reserve/tas.json (ou TAS_OUTPUT) ; une
// relance ne refait que les relevés manquants. Effacer le fichier pour repartir.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { action, depot, ouvrir, preparer, servir } from './commun.mjs';

const REPETITIONS = 5;
const POINTS = {
  montage: [],
  tab: ['tab'],
  'tab-back': ['tab', 'tab'],
  filter: ['filter'],
};

const travail = join(depot, 'tmp/reserve/tas');
const fichier = resolve(
  depot,
  process.env.TAS_OUTPUT ?? 'tmp/reserve/tas.json',
);
await mkdir(dirname(fichier), { recursive: true });
let releves = {};
try {
  releves = JSON.parse(await readFile(fichier, 'utf8'));
} catch (erreur) {
  if (erreur.code !== 'ENOENT') throw erreur;
}

const racines = {
  craft: depot,
  'craft-aa': depot,
  reserve: preparer(join(travail, 'racine')),
};
const serveurs = {};
const browser = await chromium.launch({
  headless: true,
  args: ['--js-flags=--expose-gc'],
});
try {
  for (const [nom, racine] of Object.entries(racines))
    serveurs[nom] = await servir(racine, join(travail, 'dist', nom));
  for (let rang = 0; rang < REPETITIONS; rang++)
    for (const [point, gestes] of Object.entries(POINTS))
      for (const nom of Object.keys(racines)) {
        const liste = ((releves[nom] ??= {})[point] ??= []);
        if (liste[rang] !== undefined) continue;
        const { context, page, erreurs } = await ouvrir(
          browser,
          serveurs[nom].url,
        );
        for (const geste of gestes) await action(page, geste);
        const cdp = await context.newCDPSession(page);
        await cdp.send('HeapProfiler.collectGarbage');
        await cdp.send('HeapProfiler.collectGarbage');
        const { usedSize } = await cdp.send('Runtime.getHeapUsage');
        if (erreurs.length) throw new Error(`${nom} ${point} : ${erreurs}`);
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
    Object.entries(releves).map(([nom, points]) => [
      nom,
      Object.fromEntries(
        Object.entries(points).map(([p, v]) => [p, median(v).toFixed(2)]),
      ),
    ]),
  ),
);
