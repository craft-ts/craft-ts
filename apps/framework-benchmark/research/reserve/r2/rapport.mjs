#!/usr/bin/env node
// R2 : applique les règles du plan à une série et l'ajoute à mesures/r2.json.
//   node apps/framework-benchmark/research/reserve/r2/rapport.mjs <nom de la série>
// Lit tmp/reserve-r2/serie-<nom>/report.json, tmp/reserve-r2/tas-<nom>.json,
// tmp/reserve-r2/controle/resultat.json et tmp/reserve-r2/racines/commits.json.
// Les règles sont celles de R1. S'y ajoute la comparaison de V2 (reserve) à V1
// (reserve-v1), mesurées dans les mêmes passes : V2 remplace V1 si son surcoût
// médian par rapport à main est plus faible sur mount et sur theme.
//
// Règle de lecture (docs/plans/2026-12-25-moteur-2.md, validée avant la mesure) :
// - un gain : à chaque passe, le temps de la candidate est multiplié par
//   1 + 3 x l'écart maximal du témoin de la même opération, et le gain est
//   recalculé ; il se lit s'il reste au-dessus du seuil à chaque passe ;
// - un ralentissement ou un surcoût de mémoire : s'il dépasse 3 x l'écart
//   maximal du témoin.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const depot = resolve(ici, '../../../../..');
const nom = process.argv[2];
if (!nom) throw new Error('usage : rapport.mjs <nom de la série>');
const tmp = join(depot, 'tmp/reserve-r2');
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
// craft : référence (main). craft-aa : sa copie. sans : V2, page inchangée.
// reserve : V2, la page portant l'option. reserve-v1 : V1, de même.
const VARIANTES = [
  'craft',
  'craft-aa',
  'sans',
  'reserve',
  'reserve-v1',
  'solid',
];
const SEUIL_GAIN = 0.5;
const SEUIL_RALENTISSEMENT = 0.1;
const SEUIL_TAS = 0.3;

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
  // Positif : la variante est plus lente (ou plus lourde) que la référence.
  const ecarts = (v) => valeurs[v].map((x, i) => x / valeurs.craft[i] - 1);
  const temoin = ecarts('craft-aa');
  const temoinMax = Math.max(...temoin.map(Math.abs));
  const seuil = 3 * temoinMax;
  const lecture = (v) => {
    const ecart = ecarts(v);
    return {
      ecartParPasse: ecart.map(arrondi),
      ecart: resume(ecart),
      // Gain alourdi : le temps de la variante multiplié par 1 + 3 x témoin.
      gainAlourdiParPasse: valeurs[v].map((x, i) =>
        arrondi(1 - (x * (1 + seuil)) / valeurs.craft[i]),
      ),
      passesAuDessusDe10: ecart.filter((e) => e > SEUIL_RALENTISSEMENT).length,
      passesLisiblesAuDessusDe10: ecart.filter(
        (e) => e > SEUIL_RALENTISSEMENT && e > seuil,
      ).length,
    };
  };
  operations[op] = {
    valeurs: Object.fromEntries(VARIANTES.map((v) => [v, resume(valeurs[v])])),
    temoinParPasse: temoin.map(arrondi),
    temoinMax: arrondi(temoinMax),
    seuilDeLecture: arrondi(seuil),
    sans: lecture('sans'),
    reserve: lecture('reserve'),
    v1: lecture('reserve-v1'),
  };
}

const releves = await lire(join(tmp, `tas-${nom}.json`));
const tas = Object.fromEntries(
  Object.keys(releves.craft).map((point) => {
    const par = Object.fromEntries(
      Object.entries(releves).map(([v, p]) => [v, resume(p[point])]),
    );
    const ecart = (v) => arrondi(par[v].mediane / par.craft.mediane - 1);
    return [
      point,
      {
        MiB: par,
        temoin: ecart('craft-aa'),
        sans: ecart('sans'),
        reserve: ecart('reserve'),
        v1: ecart('reserve-v1'),
      },
    ];
  }),
);
const controle = await lire(join(tmp, 'controle/resultat.json'));
const commits = await lire(join(tmp, 'racines/commits.json'));

// -- Cas d'abandon ------------------------------------------------------------
const gainTabBack = operations['tab-back'].reserve.gainAlourdiParPasse;
const abandons = [];
if (Math.min(...gainTabBack) < SEUIL_GAIN)
  abandons.push('le gain alourdi de tab-back passe sous 50 % sur une passe');
if (!controle.reussi)
  abandons.push('contrôle du DOM ou de l’état en échec, à examiner');
const sansRalentit = OPERATIONS.filter(
  (op) => operations[op].sans.passesLisiblesAuDessusDe10 > 0,
);
if (sansRalentit.length)
  abandons.push(
    `la branche sans l’option ralentit de plus de 10 %, de façon lisible : ${sansRalentit.join(', ')}`,
  );

// -- Réserves -----------------------------------------------------------------
const reserves = [];
const candidateRalentit = OPERATIONS.filter(
  (op) =>
    op !== 'tab-back' &&
    op !== 'unfilter' &&
    operations[op].reserve.passesLisiblesAuDessusDe10 > 0,
);
if (candidateRalentit.length)
  reserves.push(
    `la candidate ralentit de plus de 10 %, de façon lisible : ${candidateRalentit.join(', ')}`,
  );
const tasEnReserve = ['tab', 'filter'].filter(
  (point) =>
    tas[point].reserve > SEUIL_TAS &&
    tas[point].reserve > 3 * Math.abs(tas[point].temoin),
);
if (tasEnReserve.length)
  reserves.push(
    `tas avec une vue en réserve au-delà de +30 % : ${tasEnReserve.join(', ')}`,
  );

// -- V2 contre V1, mesurées dans les mêmes passes -----------------------------
const surcout = (op) => ({
  v2: operations[op].reserve.ecart.mediane,
  v1: operations[op].v1.ecart.mediane,
});
const comparaison = Object.fromEntries(
  OPERATIONS.map((op) => [op, surcout(op)]),
);
const v2PlusLegere = ['mount', 'theme'].every(
  (op) => comparaison[op].v2 < comparaison[op].v1,
);

const decision = abandons.length
  ? `abandon (${abandons.join(' ; ')})`
  : reserves.length
    ? 'confirmée avec réserves'
    : 'confirmée';

const serie = {
  date: new Date().toISOString(),
  commits,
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
    gainAlourdiTabBackParPasse: gainTabBack,
    gainBrutTabBackParPasse: operations['tab-back'].reserve.ecartParPasse.map(
      (e) => arrondi(-e),
    ),
    abandons,
    reserves,
    decision,
    surcoutMedianV2ContreV1: comparaison,
    v2PlusLegereSurMountEtTheme: v2PlusLegere,
  },
};

const sortie = join(ici, 'mesures/r2.json');
let donnees = { series: {} };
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
  'NODE_ENV=production PAGE_OUTPUT=tmp/reserve-r2/serie-<nom> PAGE_SCALES=1 PAGE_RUNS=15 ' +
  'PAGE_VARIANTS="craft=craft-page@tmp/reserve-r2/racines/main,craft-aa=craft-page@tmp/reserve-r2/racines/main,' +
  'sans=craft-page@tmp/reserve-r2/racines/branche,reserve=craft-page@tmp/reserve-r2/racines/candidate,' +
  'reserve-v1=craft-page@tmp/reserve-r2/racines/v1,solid=solid-page" ' +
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
        'témoin max %': (100 * o.temoinMax).toFixed(1),
        'sans %': `${pct(o.sans.ecart.mediane)} [${pct(o.sans.ecart.min)} ; ${pct(o.sans.ecart.max)}]`,
        'sans >+10 lisibles': o.sans.passesLisiblesAuDessusDe10,
        'réserve %': `${pct(o.reserve.ecart.mediane)} [${pct(o.reserve.ecart.min)} ; ${pct(o.reserve.ecart.max)}]`,
        'réserve >+10 lisibles': o.reserve.passesLisiblesAuDessusDe10,
        'V1 %': `${pct(o.v1.ecart.mediane)} [${pct(o.v1.ecart.min)} ; ${pct(o.v1.ecart.max)}]`,
      },
    ]),
  ),
);
console.log(
  'gain alourdi tab-back %',
  gainTabBack.map((g) => (100 * g).toFixed(1)),
);
console.log(
  'gain alourdi unfilter %',
  operations.unfilter.reserve.gainAlourdiParPasse.map((g) =>
    (100 * g).toFixed(1),
  ),
);
console.table(
  Object.fromEntries(
    Object.entries(tas).map(([point, t]) => [
      point,
      {
        craft: t.MiB.craft.mediane,
        sans: `${t.MiB.sans.mediane} (${pct(t.sans)} %)`,
        reserve: `${t.MiB.reserve.mediane} (${pct(t.reserve)} %)`,
        v1: `${t.MiB['reserve-v1'].mediane} (${pct(t.v1)} %)`,
        'témoin %': pct(t.temoin),
      },
    ]),
  ),
);
console.log(serie.lecture.decision, { abandons, reserves, v2PlusLegere });
