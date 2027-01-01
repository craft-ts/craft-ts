#!/usr/bin/env node
// Sonde P0 : séparer, dans les temps, la part fixe de la part des lignes. Lit
// deux séries de `mesure.mjs` de même nom, à N=200 et à N=1 :
//   NOM=ref-1 node apps/framework-benchmark/research/plancher/part-lignes.mjs
// La part des lignes est la médiane à N=200 moins la médiane à N=1 (199 lignes).
// C'est une différence de deux séries : elle est plus bruitée que chacune. La
// réponse de la sonde (règle 6) reste le rapport brut à N=200.
// Écrit `mesures/part-lignes[-<NOM>].json` (dossier : `OUTPUT`).
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { repo } from '../coeur/commun.mjs';
import { here } from './commun.mjs';

const output = resolve(repo, process.env.OUTPUT ?? join(here, 'mesures'));
const nom = process.env.NOM ? `-${process.env.NOM}` : '';
const lire = async (n) =>
  JSON.parse(await readFile(join(output, `page-n${n}${nom}.json`), 'utf8'));
const [grande, fixe] = [await lire(200), await lire(1)];

for (const cle of ['passes', 'charges'])
  if (grande[cle] !== fixe[cle])
    throw new Error(`${cle} : ${grande[cle]} à N=200, ${fixe[cle]} à N=1`);
if (grande.variantes.join() !== fixe.variantes.join())
  throw new Error('Les deux séries n’ont pas les mêmes variantes.');
if (!grande.variantes.includes('solid'))
  throw new Error('Il faut « solid » dans les séries.');
if (grande.domsDifferents.length || fixe.domsDifferents.length)
  throw new Error('DOM différents dans une des séries.');

const arrondi = (x, chiffres = 1) =>
  Math.round(x * 10 ** chiffres) / 10 ** chiffres;
const temps = {};
for (const t of ['demarrage', 'aller', 'retour']) {
  const mesure = (serie, v) => serie.lectures[v][t].mediane;
  const lignes = (v) => mesure(grande, v) - mesure(fixe, v);
  temps[t] = Object.fromEntries(
    grande.variantes.map((v) => [
      v,
      {
        brut: mesure(grande, v),
        fixe: mesure(fixe, v),
        lignes: arrondi(lignes(v)),
        partFixePourcent: arrondi((mesure(fixe, v) / mesure(grande, v)) * 100),
        brutASolid: arrondi(mesure(grande, v) / mesure(grande, 'solid'), 2),
        fixeASolid: arrondi(mesure(fixe, v) / mesure(fixe, 'solid'), 2),
        // Sans objet si les lignes de Solid ne sortent pas du bruit.
        lignesASolid:
          lignes('solid') > 0 ? arrondi(lignes(v) / lignes('solid'), 2) : null,
      },
    ]),
  );
}

const temoin = { n200: grande.temoin, n1: fixe.temoin };
const fichier = join(output, `part-lignes${nom}.json`);
await writeFile(fichier, JSON.stringify({ temps, temoin }, null, 2) + '\n');
for (const [t, variantes] of Object.entries(temps)) {
  console.log(
    `\n${t} (ms)` +
      (temoin.n200
        ? ` : écart médian du témoin ${arrondi(temoin.n200[t].median)} % à N=200, ${arrondi(temoin.n1[t].median)} % à N=1`
        : ''),
  );
  console.table(variantes);
}
console.log(`Écrit : ${fichier}`);
