#!/usr/bin/env node
// Prépare les racines de la mesure R2 sous tmp/reserve-r2/racines, depuis trois
// commits du dépôt. Rien n'est modifié dans libs/ ni dans les sources de la page.
//   node apps/framework-benchmark/research/reserve/r2/preparer.mjs <commit main> <commit V1> <commit V2>
//
//   main      : libs/ du commit de départ de la branche (référence et témoin)
//   branche   : libs/ de V2, page inchangée (« sans l'option »)
//   candidate : libs/ de V2, et l'option portée par la page (façade)
//   v1        : libs/ de V1 avec la même façade (la candidate de R1)
//   vivante   : candidate dont la mise en réserve ne suspend plus rien
//   perime    : candidate qui oublie de rejouer les effets périmés au retour
// Les deux dernières sont des témoins négatifs pour controle.mjs.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const depot = resolve(ici, '../../../../..');
const [commitMain, commitV1, commitBranche] = process.argv.slice(2);
if (!commitMain || !commitV1 || !commitBranche)
  throw new Error('usage : preparer.mjs <commit main> <commit V1> <commit V2>');

const racines = join(depot, 'tmp/reserve-r2/racines');
const SOURCES = ['libs/core/src', 'libs/component/src', 'libs/style/src'];
const GARDEES = ['onBoard', 'onFiles', 'onNotes', 'rows'];

const complet = (commit) =>
  execFileSync('git', ['rev-parse', commit], {
    cwd: depot,
    encoding: 'utf8',
  }).trim();

async function extraire(nom, commit) {
  const racine = join(racines, nom);
  await rm(racine, { recursive: true, force: true });
  await mkdir(racine, { recursive: true });
  const archive = execFileSync('git', ['archive', commit, ...SOURCES], {
    cwd: depot,
    maxBuffer: 1 << 30,
  });
  execFileSync('tar', ['-x', '-C', racine], { input: archive });
  return racine;
}

/** Remplace `ancien`, qui doit apparaître exactement une fois. */
async function remplacer(fichier, ancien, nouveau) {
  const texte = await readFile(fichier, 'utf8');
  const fois = texte.split(ancien).length - 1;
  if (fois !== 1)
    throw new Error(`${fichier} : ${fois} occurrence(s) de ${ancien.trim()}`);
  await writeFile(
    fichier,
    texte.replace(ancien, () => nouveau),
  );
}

async function copier(source, nom) {
  const racine = join(racines, nom);
  await rm(racine, { recursive: true, force: true });
  await cp(source, racine, { recursive: true });
  return racine;
}

const main = complet(commitMain);
const v1 = complet(commitV1);
const branche = complet(commitBranche);
await extraire('main', main);
const sans = await extraire('branche', branche);

const facade = await readFile(join(ici, 'facade.ts.txt'), 'utf8');
/** Ajoute à la racine la façade qui fait porter l'option à la page. */
async function porterOption(racine) {
  const index = join(racine, 'libs/component/src/index.ts');
  await writeFile(
    index,
    (await readFile(index, 'utf8')) +
      facade.replace('__GARDEES__', () => JSON.stringify(GARDEES)),
  );
  return racine;
}
const candidate = await porterOption(await copier(sans, 'candidate'));
await porterOption(await extraire('v1', v1));

const coeur = 'libs/core/src/lib/host/craft-signal.ts';
// Dans V2 la garde suspend autant que `held` : le témoin coupe la vérification.
await remplacer(
  join(await copier(candidate, 'vivante'), coeur),
  '        excluder = excluderOf(this.reserve);\n',
  '        excluder = undefined;\n',
);
// Au réveil, les effets périmés ne sont plus remis dans la file de rejeu.
await remplacer(
  join(await copier(candidate, 'perime'), coeur),
  '      effect.excluder = undefined;\n      putOff(effect);\n',
  '      effect.excluder = undefined;\n',
);

await writeFile(
  join(racines, 'commits.json'),
  JSON.stringify({ main, v1, branche, gardees: GARDEES }, null, 2) + '\n',
);
console.log(racines, { main, v1, branche });
