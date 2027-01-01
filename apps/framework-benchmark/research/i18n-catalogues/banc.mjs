#!/usr/bin/env node
// Sonde I0, la mesure (à lancer seul, sur une machine calme) : le temps
// d'évaluation de catalogues fabriqués, dans Chromium, avec et sans le greffon,
// toutes langues chargées ou la langue active seule.
//
//   export NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=...
//   PASSES=15 CHARGES=5 NOM=ref-1 node \
//     apps/framework-benchmark/research/i18n-catalogues/banc.mjs
//
// TEXTES, LANGUES, VARIANTES : des listes séparées par des virgules. Écrit
// `mesures/evaluation[-NOM].json` (dossier : `OUTPUT`) et ne remplace jamais un
// fichier. Le verdict reste au coordinateur.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { version as vite } from 'vite';
import { requireProduction } from '../../production-only.mjs';
import {
  BASE,
  charger,
  construire,
  ecrireCas,
  empreinteDe,
  estActive,
  here,
  mediane,
  ordre,
  preparerRacine,
  repo,
  servir,
  VARIANTES as CONNUES,
} from './commun.mjs';

requireProduction();

const liste = (nom, defaut) =>
  (process.env[nom] ?? defaut)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
const TEXTES = liste('TEXTES', '2000,4000,8000,16000,32000').map(Number);
const LANGUES = liste('LANGUES', '1,2,4').map(Number);
const VARIANTES = liste('VARIANTES', CONNUES.join(','));
const PASSES = Number(process.env.PASSES ?? 15);
const CHARGES = Number(process.env.CHARGES ?? 5);
const TEMPS = ['evaluation', 'import'];
const output = resolve(repo, process.env.OUTPUT ?? join(here, 'mesures'));
const fichier = join(
  output,
  `evaluation${process.env.NOM ? `-${process.env.NOM}` : ''}.json`,
);

if (!VARIANTES.includes('balise'))
  throw new Error('VARIANTES doit contenir « balise », la référence.');
const inconnues = VARIANTES.filter((v) => !CONNUES.includes(v));
if (inconnues.length) throw new Error(`Variantes inconnues : ${inconnues}`);
if (new Set(VARIANTES).size !== VARIANTES.length)
  throw new Error('VARIANTES contient un nom deux fois.');
for (const [cle, valeur] of Object.entries({ PASSES, CHARGES }))
  if (!Number.isInteger(valeur) || valeur < 1)
    throw new Error(`${cle} invalide : ${process.env[cle]}`);
if (existsSync(fichier))
  throw new Error(`${fichier} existe déjà : changer NOM.`);

const arrondi = (x, chiffres = 2) =>
  x === null ? null : Math.round(x * 10 ** chiffres) / 10 ** chiffres;

await mkdir(output, { recursive: true });
const chargeAuDebut = loadavg();
const racine = await preparerRacine();
const browser = await chromium.launch();
const serveurs = [];
try {
  const cas = [];
  for (const textes of TEXTES)
    for (const nombre of LANGUES) {
      const un = await ecrireCas(racine, textes, nombre);
      const variantes = [];
      for (const variante of VARIANTES) {
        const construite = await construire(racine, un, variante);
        const serveur = await servir(construite.sortie);
        serveurs.push(serveur);
        variantes.push({ ...construite, url: serveur.url });
      }
      cas.push({ ...un, nom: `${textes}-${nombre}`, variantes });
      console.log(`construit : ${textes} textes, ${nombre} langue(s)`);
    }

  const brut = [];
  /** cas -> mode (tout, active) -> empreintes des catalogues lus */
  const empreintes = {};
  for (let passe = 0; passe < PASSES; passe++) {
    for (const un of ordre(cas, passe)) {
      for (const variante of ordre(un.variantes, passe)) {
        const charges = [];
        for (let charge = 0; charge < CHARGES; charge++) {
          const { empreinte, ...temps } = await charger(
            browser,
            variante.url,
            variante.demandes,
            { lire: passe === 0 && charge === 0 },
          );
          charges.push(temps);
          if (empreinte) {
            const mode = estActive(variante.variante) ? 'active' : 'tout';
            ((empreintes[un.nom] ??= {})[mode] ??= new Set()).add(empreinte);
          }
        }
        brut.push({
          passe,
          cas: un.nom,
          variante: variante.variante,
          ...Object.fromEntries(
            TEMPS.map((t) => [t, mediane(charges.map((c) => c[t]))]),
          ),
          charges,
        });
      }
    }
    console.log(`passe ${passe + 1}/${PASSES}`);
  }

  const resultats = cas.map((un) => {
    const passesDe = (variante, t) =>
      brut
        .filter((r) => r.cas === un.nom && r.variante === variante)
        .map((r) => r[t]);
    // Écart du témoin à la référence, passe par passe, en valeur absolue et en %.
    const temoin = VARIANTES.includes('temoin')
      ? Object.fromEntries(
          TEMPS.map((t) => {
            const reference = passesDe('balise', t);
            const ecarts = passesDe('temoin', t).map(
              (x, i) => Math.abs(x / reference[i] - 1) * 100,
            );
            return [
              t,
              { median: mediane(ecarts), maximum: Math.max(...ecarts) },
            ];
          }),
        )
      : null;
    const lectures = Object.fromEntries(
      VARIANTES.map((v) => [
        v,
        Object.fromEntries(
          TEMPS.map((t) => {
            const valeur = mediane(passesDe(v, t));
            const ecart = (valeur / mediane(passesDe('balise', t)) - 1) * 100;
            return [
              t,
              {
                mediane: arrondi(valeur),
                ecartPourcent: arrondi(ecart, 1),
                lisible:
                  v === 'balise' || v === 'temoin' || !temoin
                    ? null
                    : Math.abs(ecart) > 10 &&
                      Math.abs(ecart) > 3 * temoin[t].median,
              },
            ];
          }),
        ),
      ]),
    );
    const differentes = Object.entries(empreintes[un.nom] ?? {}).filter(
      ([, lues]) => lues.size > 1,
    );
    return {
      textes: un.textes,
      langues: un.nombre,
      octets: Object.fromEntries(
        un.variantes.map((v) => [v.variante, v.octets]),
      ),
      memesCatalogues: differentes.length === 0,
      temoin,
      lectures,
    };
  });

  await writeFile(
    fichier,
    JSON.stringify(
      {
        base: BASE,
        greffon: empreinteDe(readFileSync(join(here, 'greffon.diff'))),
        passes: PASSES,
        charges: CHARGES,
        variantes: VARIANTES,
        navigateur: browser.version(),
        vite,
        chargeMachine: { debut: chargeAuDebut, fin: loadavg() },
        resultats,
        brut,
      },
      null,
      2,
    ) + '\n',
  );

  console.log(`\n${PASSES} passes, ${CHARGES} chargements (ms)`);
  for (const r of resultats) {
    console.log(
      `\n${r.textes} textes, ${r.langues} langue(s)` +
        (r.temoin
          ? ` : écart médian du témoin ${arrondi(r.temoin.evaluation.median, 1)} % (évaluation)`
          : ' : pas de témoin, rien n’est déclaré lisible') +
        (r.memesCatalogues ? '' : '  CATALOGUES DIFFÉRENTS'),
    );
    for (const v of VARIANTES) {
      const l = r.lectures[v];
      const o = r.octets[v].telecharges;
      console.log(
        `  ${v.padEnd(15)}` +
          TEMPS.map(
            (t) =>
              ` ${t} ${String(l[t].mediane).padStart(8)}` +
              ` (${String(l[t].ecartPourcent).padStart(6)} %` +
              (l[t].lisible === null
                ? ''
                : l[t].lisible
                  ? ', lisible'
                  : ', non lisible') +
              ')',
          ).join(' ;') +
          ` ; ${o.bruts} octets, ${o.gzip} gzip`,
      );
    }
  }
  console.log(`\nÉcrit : ${fichier}`);
  if (resultats.some((r) => !r.memesCatalogues)) process.exitCode = 1;
} finally {
  await browser.close();
  for (const serveur of serveurs) await serveur.fermer();
  await racine.nettoyer();
}
