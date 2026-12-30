#!/usr/bin/env node
// Sonde C0 : les comptes (états, méthodes, injecteurs, effets, composants,
// liens, entrées du registre...) au démarrage, à l'aller et au retour. Ce ne
// sont pas des temps : ils sont stables d'un chargement à l'autre.
//   VARIANTES=main,borne N=200 NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/coeur/comptes.mjs
// `VARIANTES` : `main`, un nom de `retraits.mjs` ou `page-<variante>`.
// Écrit `mesures/comptes-n<N>.json`.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

process.env.ESPACE ||= 'comptes';
const commun = await import('./commun.mjs');
const { compteur, greffonDe, NOMS_DES_COMPTES } = await import(
  './retraits.mjs'
);
const { sourceDe } = await import('./variantes-page.mjs');

/** La construction instrumentée d'une variante : greffon après les retraits. */
export function construireComptee(nom, { plugins = [] } = {}) {
  const page = nom.startsWith('page-') ? sourceDe(nom) : undefined;
  const retrait = page || nom === 'main' ? [] : [greffonDe(nom)];
  return commun.construireCraft(`c-${nom}`, {
    page,
    minify: false,
    plugins: [...retrait, ...plugins, compteur()],
  });
}

export const allerSur = async (page, n) => {
  await page.click('nav button:nth-child(2)');
  await page.waitForFunction(
    (attendu) => document.querySelectorAll('.brouillon li').length === attendu,
    n || 3,
  );
  await commun.domStable(page);
};

export const revenirDe = async (page, n) => {
  await page.click('nav button:nth-child(1)');
  await page.waitForFunction(
    (attendu) =>
      !document.querySelector('.brouillon') &&
      document.getElementsByClassName('ligne').length === attendu,
    n || 4,
  );
  await commun.domStable(page);
};

export const lireComptes = (page) =>
  page.evaluate(
    (noms) =>
      Object.fromEntries(noms.map((nom) => [nom, globalThis.__c?.[nom] ?? 0])),
    NOMS_DES_COMPTES,
  );

const difference = (apres, avant) =>
  Object.fromEntries(
    Object.entries(apres).map(([nom, x]) => [nom, x - avant[nom]]),
  );

/** `{ demarrage, aller, retour }`, chaque phase comptée seule. */
export async function compter(browser, variante, n) {
  const { contexte, page, erreurs } = await commun.ouvrir(browser, variante, n);
  try {
    await commun.domStable(page);
    const depart = await lireComptes(page);
    await allerSur(page, n);
    const second = await lireComptes(page);
    await revenirDe(page, n);
    const fin = await lireComptes(page);
    commun.exigerSansErreur(variante, erreurs);
    return {
      demarrage: depart,
      aller: difference(second, depart),
      retour: difference(fin, second),
    };
  } finally {
    await contexte.close();
  }
}

export function afficherComptes(comptes) {
  const variantes = Object.keys(comptes);
  for (const phase of ['demarrage', 'aller', 'retour']) {
    console.log(`\n${phase}`);
    console.log(''.padEnd(30) + variantes.map((v) => v.padStart(16)).join(''));
    for (const nom of NOMS_DES_COMPTES)
      console.log(
        nom.padEnd(30) +
          variantes
            .map((v) => String(comptes[v][phase][nom]).padStart(16))
            .join(''),
      );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { chromium } = await import('@playwright/test');
  const noms = (process.env.VARIANTES ?? 'main,borne').split(',');
  const n = Number(process.env.N ?? 200);
  const browser = await chromium.launch();
  try {
    const comptes = {};
    for (const nom of noms)
      comptes[nom] = await compter(browser, await construireComptee(nom), n);
    afficherComptes(comptes);
    const dossier = join(commun.here, 'mesures');
    await mkdir(dossier, { recursive: true });
    await writeFile(
      join(dossier, `comptes-n${n}.json`),
      JSON.stringify({ n, comptes }, null, 2) + '\n',
    );
  } finally {
    await browser.close();
    await commun.fermer();
  }
}
