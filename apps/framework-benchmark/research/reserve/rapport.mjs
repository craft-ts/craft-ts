#!/usr/bin/env node
// Applique la règle du plan à une série et l'ajoute à mesures/r0.json.
//   node apps/framework-benchmark/research/reserve/rapport.mjs [executeur|relecteur]
// Lit tmp/reserve/serie-<nom>/report.json, le tas (tmp/reserve/tas.json pour
// l'exécuteur, tas-<nom>.json sinon) et tmp/reserve/controle/resultat.json.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const depot = resolve(ici, '../../../..');
const nom = process.argv[2] ?? 'executeur';
const tmp = join(depot, 'tmp/reserve');
const lire = async (chemin) => JSON.parse(await readFile(chemin, 'utf8'));
const texte = (chemin) => readFile(chemin, 'utf8').catch(() => null);

const OPERATIONS = [
  'mount',
  'toggle-one',
  'counter',
  'filter',
  'unfilter',
  'sort',
  'tab',
  'tab-back',
  'theme',
  'remount',
];
const VARIANTES = ['craft', 'craft-aa', 'reserve', 'solid'];

const mediane = (v) => {
  const t = [...v].sort((a, b) => a - b);
  const m = t.length >> 1;
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
};
const arrondi = (x) => Number(x.toFixed(3));
const resume = (v) => ({
  mediane: arrondi(mediane(v)),
  min: arrondi(Math.min(...v)),
  max: arrondi(Math.max(...v)),
});

const rapport = await lire(join(tmp, `serie-${nom}/report.json`));
const { samples } = rapport.cases[0];
const passes = samples.craft.length;
if (passes < 15) throw new Error(`${passes} passes : il en faut 15`);

const operations = {};
for (const op of [...OPERATIONS, 'heapMountMiB', 'heapMiB']) {
  const valeurs = Object.fromEntries(
    VARIANTES.map((v) => [v, samples[v].map((s) => s[op])]),
  );
  const rapportA = (v) => valeurs[v].map((x, i) => x / valeurs.craft[i] - 1);
  const ecart = rapportA('reserve');
  const temoinMax = Math.max(...rapportA('craft-aa').map(Math.abs));
  const seuil = 3 * temoinMax;
  operations[op] = {
    valeurs: Object.fromEntries(VARIANTES.map((v) => [v, resume(valeurs[v])])),
    // Positif : la candidate est plus lente (ou plus lourde) que la référence.
    ecartParPasse: ecart.map(arrondi),
    ecart: resume(ecart),
    temoinParPasse: rapportA('craft-aa').map(arrondi),
    temoinMax: arrondi(temoinMax),
    seuilDeLecture: arrondi(seuil),
    passesLisibles: ecart.filter((e) => Math.abs(e) > seuil).length,
    passesAuDessusDe10: ecart.filter((e) => e > 0.1).length,
    passesLisiblesAuDessusDe10: ecart.filter((e) => e > 0.1 && e > seuil)
      .length,
  };
}

const gainTabBack = operations['tab-back'].ecartParPasse.map((e) => -e);
const abandonTabBack = Math.min(...gainTabBack) < 0.5;
const ralentissements = OPERATIONS.filter(
  (op) =>
    op !== 'tab-back' &&
    op !== 'unfilter' &&
    operations[op].passesLisiblesAuDessusDe10 > 0,
);

const fichierTas = join(
  tmp,
  nom === 'executeur' ? 'tas.json' : `tas-${nom}.json`,
);
const releves = await lire(fichierTas);
const tas = Object.fromEntries(
  Object.keys(releves.craft).map((point) => {
    const par = Object.fromEntries(
      Object.entries(releves).map(([v, p]) => [v, resume(p[point])]),
    );
    return [
      point,
      {
        MiB: par,
        ecart: arrondi(par.reserve.mediane / par.craft.mediane - 1),
        temoin: arrondi(par['craft-aa'].mediane / par.craft.mediane - 1),
      },
    ];
  }),
);
const controle = await lire(join(tmp, 'controle/resultat.json'));

const decision = abandonTabBack
  ? 'abandon (tab-back gagne moins de 50 % sur une passe)'
  : !controle.reussi
    ? 'abandon ou contrôle en échec, à examiner'
    : operations['tab-back'].passesLisibles < passes
      ? 'non concluant (gain de tab-back sous trois fois le témoin)'
      : 'prête sous conditions';

const serie = {
  date: new Date().toISOString(),
  commit: execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: depot,
    encoding: 'utf8',
  }).trim(),
  chargeAvant: await texte(join(tmp, `serie-${nom}/charge-avant.txt`)),
  chargeApres: await texte(join(tmp, `serie-${nom}/charge-apres.txt`)),
  passes,
  equivalence: {
    instantanes: rapport.equivalence[1].steps,
    instances: rapport.equivalence[1].instances,
    types: rapport.equivalence[1].types,
  },
  echantillons: samples,
  operations,
  tas: { releves, resume: tas },
  lecture: {
    abandonTabBack,
    gainTabBackParPasse: gainTabBack.map(arrondi),
    reserveRalentissement: ralentissements,
    reserveTas: tas.tab.ecart > 0.3,
    decision,
  },
};

const sortie = join(ici, 'mesures/r0.json');
let donnees = { series: { executeur: null, relecteur: null } };
try {
  donnees = await lire(sortie);
} catch (erreur) {
  if (erreur.code !== 'ENOENT') throw erreur;
}
donnees.versions = {
  node: process.version,
  processeur: `${cpus().length} x ${cpus()[0].model}`,
  'alien-signals': (
    await lire(join(depot, 'node_modules/alien-signals/package.json'))
  ).version,
  vite: (await lire(join(depot, 'node_modules/vite/package.json'))).version,
  playwright: (
    await lire(join(depot, 'node_modules/@playwright/test/package.json'))
  ).version,
};
donnees.commande =
  `NODE_ENV=production PAGE_OUTPUT=tmp/reserve/serie-${nom} PAGE_SCALES=1 PAGE_RUNS=15 ` +
  'PAGE_VARIANTS="craft=craft-page,craft-aa=craft-page,reserve=craft-page@tmp/reserve/racine,solid=solid-page" ' +
  'node apps/framework-benchmark/page-lab.mjs';
donnees.controle = controle;
donnees.series[nom] = serie;
await mkdir(dirname(sortie), { recursive: true });
await writeFile(sortie, JSON.stringify(donnees, null, 2) + '\n');

const pct = (x) => `${x >= 0 ? '+' : ''}${(100 * x).toFixed(1)}`;
const fourchette = (r) => `${r.mediane} [${r.min} ; ${r.max}]`;
console.table(
  Object.fromEntries(
    Object.entries(operations).map(([op, o]) => [
      op,
      {
        ...Object.fromEntries(
          VARIANTES.map((v) => [v, fourchette(o.valeurs[v])]),
        ),
        'écart %': `${pct(o.ecart.mediane)} [${pct(o.ecart.min)} ; ${pct(o.ecart.max)}]`,
        'témoin max %': (100 * o.temoinMax).toFixed(1),
        lisibles: o.passesLisibles,
        '>+10': o.passesAuDessusDe10,
      },
    ]),
  ),
);
console.log(
  'gain tab-back %',
  gainTabBack.map((g) => (100 * g).toFixed(1)),
);
console.log(
  'gain unfilter %',
  operations.unfilter.ecartParPasse.map((e) => (-100 * e).toFixed(1)),
);
console.log(serie.lecture);
