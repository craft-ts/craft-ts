#!/usr/bin/env node
// Sonde S0 : la page à lignes reste-t-elle la même avec un correctif ?
//   VARIANTES=main,temoin,ensemble NODE_ENV=production \
//     PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/etat/verif-page.mjs
// Parcours entier et trois moments à N=0 et N=200 (même DOM que `main`, aucune
// erreur), témoin de sensibilité, vingt allers et retours (nœuds, écouteurs,
// tas), et comptes du démarrage, de l'aller et du retour. Code 1 au moindre
// écart de DOM, de nœuds, d'écouteurs, ou tas au-delà de `main` de 10 %.
// Écrit `mesures/verif-page[-NOM].json`.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import {
  domStable,
  exigerSansErreur,
  fermer,
  mesurer,
  ouvrir,
  parcours,
} from '../coeur/commun.mjs';
import {
  compteur,
  construirePage,
  construireVariante,
  here,
  NOMS_DU_MOTEUR,
} from './commun.mjs';

const VARIANTES = (process.env.VARIANTES ?? 'main,temoin,ensemble').split(',');
const PAGES = [0, 200];
const rates = [];
const verifier = (condition, message) => {
  if (!condition) rates.push(message);
};

async function lireTout(browser, variante) {
  const lu = {};
  for (const n of PAGES) {
    lu[`parcours N=${n}`] = JSON.stringify(
      await parcours(browser, variante, n),
    );
    const { doms } = await mesurer(browser, variante, n, { lire: true });
    lu[`moments N=${n}`] = JSON.stringify(doms);
  }
  return lu;
}

const allerRetour = async (page, lignes, articles) => {
  await page.click('nav button:nth-child(2)');
  await page.waitForFunction(
    (x) => document.querySelectorAll('.brouillon li').length === x,
    articles,
  );
  await page.click('nav button:nth-child(1)');
  await page.waitForFunction(
    (x) =>
      !document.querySelector('.brouillon') &&
      document.getElementsByClassName('ligne').length === x,
    lignes,
  );
};

/** Vingt allers et retours, puis ce qui reste après ramasse-miettes forcé. */
async function fuites(browser, variante) {
  const { contexte, page, erreurs } = await ouvrir(browser, variante, 200);
  const cdp = await contexte.newCDPSession(page);
  const lire = async () => {
    await domStable(page);
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return { noeuds: nodes, ecouteurs: jsEventListeners, tas: usedSize };
  };
  await allerRetour(page, 200, 200);
  const apresUn = await lire();
  for (let i = 0; i < 19; i++) await allerRetour(page, 200, 200);
  const apresVingt = await lire();
  exigerSansErreur(variante, erreurs);
  await contexte.close();
  return { apresUn, apresVingt };
}

/** Les comptes d'une construction instrumentée, chaque phase seule. */
async function compter(browser, nom) {
  const absents = new Set();
  const variante = await construirePage(nom, {
    label: `c-${nom}`,
    minify: false,
    plugins: [compteur(absents)],
  });
  const { contexte, page, erreurs } = await ouvrir(browser, variante, 200);
  const lire = async () => {
    await domStable(page);
    return page.evaluate(() => ({ ...globalThis.__c }));
  };
  const difference = (apres, avant) =>
    Object.fromEntries(
      NOMS_DU_MOTEUR.map((k) => [
        k,
        absents.has(k) ? 'absent' : (apres[k] ?? 0) - (avant[k] ?? 0),
      ]),
    );
  const depart = await lire();
  await page.click('nav button:nth-child(2)');
  await page.waitForFunction(
    () => document.querySelectorAll('.brouillon li').length === 200,
  );
  const second = await lire();
  await page.click('nav button:nth-child(1)');
  await page.waitForFunction(
    () =>
      !document.querySelector('.brouillon') &&
      document.getElementsByClassName('ligne').length === 200,
  );
  const fin = await lire();
  exigerSansErreur(variante, erreurs);
  await contexte.close();
  return {
    demarrage: difference(depart, {}),
    aller: difference(second, depart),
    retour: difference(fin, second),
  };
}

const browser = await chromium.launch();
try {
  const sortie = { variantes: VARIANTES, doms: {}, fuites: {}, comptes: {} };
  const main = await construireVariante('main');
  const reference = await lireTout(browser, main);
  const fuitesDeMain = await fuites(browser, main);
  sortie.fuites.main = fuitesDeMain;

  const sansAria = await construirePage('main', {
    label: 'sans-aria',
    changer: (source) => {
      if (!source.includes("'aria-expanded'"))
        throw new Error('Le témoin de sensibilité ne trouve pas son motif.');
      return source.replaceAll("'aria-expanded'", "'data-craft-ote'");
    },
  });
  sortie.sensibilite =
    JSON.stringify(await parcours(browser, sansAria, 0)) !==
    reference['parcours N=0'];
  verifier(sortie.sensibilite, 'témoin de sensibilité : rien n’est vu');

  for (const nom of VARIANTES.filter((v) => v !== 'main')) {
    const variante = await construireVariante(nom);
    const lu = await lireTout(browser, variante);
    sortie.doms[nom] = {};
    for (const [cle, dom] of Object.entries(lu)) {
      const meme = dom === reference[cle];
      sortie.doms[nom][cle] = meme ? 'même DOM' : 'DIFFÉRENT';
      verifier(meme, `${nom} : ${cle} différent`);
    }
    if (nom === 'solid') continue;
    const f = await fuites(browser, variante);
    sortie.fuites[nom] = f;
    for (const cle of ['noeuds', 'ecouteurs'])
      verifier(
        f.apresVingt[cle] === fuitesDeMain.apresVingt[cle],
        `${nom} : ${cle} ${f.apresVingt[cle]} au lieu de ${fuitesDeMain.apresVingt[cle]}`,
      );
    verifier(
      f.apresVingt.tas < fuitesDeMain.apresVingt.tas * 1.1,
      `${nom} : tas ${f.apresVingt.tas} au lieu de ${fuitesDeMain.apresVingt.tas}`,
    );
  }
  for (const nom of VARIANTES.filter((v) => v !== 'solid' && v !== 'temoin'))
    sortie.comptes[nom] = await compter(browser, nom);
  sortie.rates = rates;

  const dossier = join(here, 'mesures');
  await mkdir(dossier, { recursive: true });
  const fichier = join(
    dossier,
    `verif-page${process.env.NOM ? `-${process.env.NOM}` : ''}.json`,
  );
  await writeFile(fichier, JSON.stringify(sortie, null, 1) + '\n');
  console.log(
    JSON.stringify({ doms: sortie.doms, fuites: sortie.fuites }, null, 0),
  );
  for (const [nom, phases] of Object.entries(sortie.comptes))
    for (const [phase, c] of Object.entries(phases))
      console.log(
        `${nom} ${phase} ${Object.entries(c)
          .filter(([, v]) => v !== 0)
          .map(([k, v]) => `${k}=${v}`)
          .join(' ')}`,
      );
  console.log(`Témoin de sensibilité vu : ${sortie.sensibilite}`);
  console.log(`Écrit : ${fichier}`);
  if (rates.length) {
    console.error(`RATÉS :\n${rates.join('\n')}`);
    process.exitCode = 1;
  } else console.log('Aucun raté.');
} finally {
  await browser.close();
  await fermer();
}
