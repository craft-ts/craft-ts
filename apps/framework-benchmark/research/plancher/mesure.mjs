#!/usr/bin/env node
// Sonde P0, la mesure (à lancer seul, sur une machine calme). La copie de
// `etat/mesure-page.mjs`, avec les six variantes de la sonde et un autre ordre
// de passage (carré de Williams) :
//   VARIANTES=main,temoin,solid,rapide,nus,plancher N=200 PASSES=15 CHARGES=5 \
//     NOM=ref-1 NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/plancher/mesure.mjs
// Écrit `mesures/page-n<N>[-<NOM>].json` (dossier : `OUTPUT`). La réponse de la
// sonde est `lectures.plancher.<temps>.rapportASolid` ; le verdict reste au
// coordinateur.
import { mkdir, writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { version as vite } from 'vite';
import { fermer, mediane, mesurer, repo } from '../coeur/commun.mjs';
import { construireVariante, here } from './commun.mjs';

const VARIANTES = (
  process.env.VARIANTES ?? 'main,temoin,solid,rapide,nus,plancher'
)
  .split(',')
  .map((nom) => nom.trim())
  .filter(Boolean);
const N = Number(process.env.N ?? 200);
const PASSES = Number(process.env.PASSES ?? 15);
const CHARGES = Number(process.env.CHARGES ?? 5);
const output = resolve(repo, process.env.OUTPUT ?? join(here, 'mesures'));
const nom = process.env.NOM ? `-${process.env.NOM}` : '';
const TEMPS = ['demarrage', 'aller', 'retour'];
const MOMENTS = TEMPS;

if (!VARIANTES.includes('main'))
  throw new Error('VARIANTES doit contenir « main », la référence des écarts.');
if (new Set(VARIANTES).size !== VARIANTES.length)
  throw new Error('VARIANTES contient un nom deux fois.');
for (const [cle, valeur] of Object.entries({ N, PASSES, CHARGES }))
  if (!Number.isInteger(valeur) || valeur < (cle === 'N' ? 0 : 1))
    throw new Error(`${cle} invalide : ${process.env[cle]}`);

/**
 * Carré de Williams : sur `n` passes (`2n` si `n` est impair), chaque variante
 * prend chaque rang autant de fois et suit chaque autre autant de fois.
 */
function ordre(liste, passe) {
  const n = liste.length;
  const premiere = liste.map((_, i) => (i % 2 ? (i + 1) / 2 : (n - i / 2) % n));
  const tournee = premiere.map((rang) => liste[(rang + passe) % n]);
  return n % 2 && Math.floor(passe / n) % 2 ? tournee.reverse() : tournee;
}

const arrondi = (x, chiffres = 1) =>
  x === null ? null : Math.round(x * 10 ** chiffres) / 10 ** chiffres;

await mkdir(output, { recursive: true });
const chargeAuDebut = loadavg();
const browser = await chromium.launch();
try {
  const variantes = [];
  for (const variante of VARIANTES)
    variantes.push(await construireVariante(variante));

  const brut = [];
  /** moment -> DOM -> variantes qui l'ont donné */
  const doms = Object.fromEntries(MOMENTS.map((m) => [m, new Map()]));
  for (let passe = 0; passe < PASSES; passe++) {
    for (const variante of ordre(variantes, passe)) {
      const charges = [];
      for (let charge = 0; charge < CHARGES; charge++) {
        const { doms: lus, ...temps } = await mesurer(browser, variante, N, {
          lire: charge === CHARGES - 1,
        });
        charges.push(temps);
        for (const [moment, dom] of Object.entries(lus ?? {})) {
          if (!doms[moment].has(dom)) doms[moment].set(dom, new Set());
          doms[moment].get(dom).add(variante.label);
        }
      }
      brut.push({
        passe,
        variante: variante.label,
        ...Object.fromEntries(
          TEMPS.map((t) => [t, mediane(charges.map((c) => c[t]))]),
        ),
        charges,
      });
    }
    console.log(`passe ${passe + 1}/${PASSES}`);
  }

  const passesDe = (label, temps) =>
    brut.filter((r) => r.variante === label).map((r) => r[temps]);
  const medianes = Object.fromEntries(
    VARIANTES.map((v) => [
      v,
      Object.fromEntries(TEMPS.map((t) => [t, mediane(passesDe(v, t))])),
    ]),
  );
  // Écart du témoin à main, passe par passe, en valeur absolue et en %.
  const temoin = VARIANTES.includes('temoin')
    ? Object.fromEntries(
        TEMPS.map((t) => {
          const main = passesDe('main', t);
          const ecarts = passesDe('temoin', t).map(
            (x, i) => Math.abs(x / main[i] - 1) * 100,
          );
          return [
            t,
            {
              ecarts: ecarts.map((e) => arrondi(e)),
              median: mediane(ecarts),
              maximum: Math.max(...ecarts),
            },
          ];
        }),
      )
    : null;
  const lectures = Object.fromEntries(
    VARIANTES.map((v) => [
      v,
      Object.fromEntries(
        TEMPS.map((t) => {
          const valeur = medianes[v][t];
          const ecart = (valeur / medianes.main[t] - 1) * 100;
          const main = passesDe('main', t);
          return [
            t,
            {
              mediane: arrondi(valeur),
              rapportAMain: arrondi(valeur / medianes.main[t], 3),
              rapportASolid: medianes.solid
                ? arrondi(valeur / medianes.solid[t], 3)
                : null,
              // Écart des médianes à main.
              ecartPourcent: arrondi(ecart),
              // À titre de contrôle : médiane des écarts passe par passe.
              ecartApparie: arrondi(
                mediane(passesDe(v, t).map((x, i) => (x / main[i] - 1) * 100)),
              ),
              lisible:
                v === 'main' || v === 'temoin' || !temoin
                  ? null
                  : Math.abs(ecart) > 10 &&
                    Math.abs(ecart) > 3 * temoin[t].median,
            },
          ];
        }),
      ),
    ]),
  );
  const domsDifferents = MOMENTS.filter((m) => doms[m].size > 1).map((m) => ({
    moment: m,
    groupes: [...doms[m].values()].map((s) => [...s]),
  }));

  const fichier = join(output, `page-n${N}${nom}.json`);
  await writeFile(
    fichier,
    JSON.stringify(
      {
        passes: PASSES,
        charges: CHARGES,
        n: N,
        variantes: VARIANTES,
        navigateur: browser.version(),
        vite,
        chargeMachine: { debut: chargeAuDebut, fin: loadavg() },
        octets: Object.fromEntries(variantes.map((v) => [v.label, v.octets])),
        domsDifferents,
        temoin,
        lectures,
        brut,
      },
      null,
      2,
    ) + '\n',
  );

  console.log(`\nN=${N}, ${PASSES} passes, ${CHARGES} chargements (ms)`);
  for (const t of TEMPS) {
    console.log(
      `\n${t}` +
        (temoin
          ? ` : écart du témoin, médian ${arrondi(temoin[t].median)} %, maximum ${arrondi(temoin[t].maximum)} %`
          : ' : pas de témoin, rien n’est déclaré lisible'),
    );
    for (const v of VARIANTES) {
      const l = lectures[v][t];
      console.log(
        `  ${v.padEnd(24)} ${String(l.mediane).padStart(8)}` +
          `  écart à main ${String(l.ecartPourcent).padStart(7)} %` +
          (l.rapportASolid === null ? '' : `  / solid ${l.rapportASolid}`) +
          (l.lisible === null ? '' : l.lisible ? '  lisible' : '  non lisible'),
      );
    }
  }
  console.log(`\nÉcrit : ${fichier}`);
  if (domsDifferents.length) {
    console.error(`DOM différents : ${JSON.stringify(domsDifferents)}`);
    process.exitCode = 1;
  } else console.log('Même DOM pour toutes les variantes aux trois moments.');
} finally {
  await browser.close();
  await fermer();
}
