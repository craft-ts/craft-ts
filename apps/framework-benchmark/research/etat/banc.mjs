#!/usr/bin/env node
// Sonde S0 : le banc étroit. Ce que crée un état, en comptes, en octets et en
// temps par millier d'états.
//   VARIANTES=main,temoin NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/etat/banc.mjs
// `TEMPS=0` : les comptes seuls. `PASSES` (9), `TOURS` (9), `NOM`.
// Les comptes sont pris sur une construction non minifiée et instrumentée, les
// temps sur une construction minifiée sans compteur. Le cas « proprietaire »
// (l'injecteur seul) est soustrait de tous les autres. Écrit
// `mesures/banc[-NOM].json`.
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { productionOnly, requireProduction } from '../../production-only.mjs';
import { fermer, mediane } from '../coeur/commun.mjs';
import {
  alias,
  compterLeLangage,
  compteur,
  construire,
  here,
  NOMS_DU_LANGAGE,
  NOMS_DU_MOTEUR,
  pageRootDe,
  racine,
} from './commun.mjs';

requireProduction();
const VARIANTES = (process.env.VARIANTES ?? 'main,temoin').split(',');
const PASSES = Number(process.env.PASSES ?? 9);
const TOURS = Number(process.env.TOURS ?? 9);
const TEMPS = process.env.TEMPS !== '0';
const N = 1000;
const CAS = ['proprietaire', 'nu', 'insertion', 'methode', 'deux', 'derive'];
const PHASES = ['creer', 'lire', 'relire', 'appeler', 'rappeler', 'detruire'];
const arrondi = (x) => Math.round(x * 100) / 100;

async function page(label, variante, { plugins = [], minify }) {
  const pageRoot = await pageRootDe(label);
  await writeFile(
    join(pageRoot, 'index.html'),
    '<!doctype html><meta charset="utf-8"><script type="module" src="./main.ts"></script>\n',
  );
  await copyFile(join(here, 'banc-page.ts.txt'), join(pageRoot, 'main.ts'));
  return construire(label, pageRoot, {
    minify,
    plugins: [productionOnly(), ...plugins],
    resolve: { alias: alias(racine(variante)) },
  });
}

async function ouvrir(browser, variante, avant) {
  const contexte = await browser.newContext();
  const onglet = await contexte.newPage();
  onglet.setDefaultTimeout(300_000);
  const erreurs = [];
  onglet.on('pageerror', (e) => erreurs.push(e.stack ?? e.message));
  if (avant) await onglet.addInitScript(avant);
  await onglet.goto(variante.url);
  await onglet.waitForFunction(() => globalThis.banc);
  return { contexte, onglet, erreurs };
}

/** Comptes de chaque phase et octets du tas, pour un cas, sur une page neuve. */
async function compterCas(browser, variante, cas) {
  const { contexte, onglet, erreurs } = await ouvrir(
    browser,
    variante,
    compterLeLangage,
  );
  const cdp = await contexte.newCDPSession(onglet);
  const tas = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize;
  };
  const appel = (phase) =>
    onglet.evaluate((nom) => globalThis.banc[nom](), phase);
  const comptes = () => onglet.evaluate(() => ({ ...globalThis.__c }));
  // Un premier tour crée ce qui n'existe qu'une fois (services globaux).
  await onglet.evaluate((nom) => {
    globalThis.banc.ouvrir(nom, 10);
    for (const phase of ['creer', 'lire', 'appeler', 'detruire'])
      globalThis.banc[phase]();
  }, cas);
  await onglet.evaluate(([nom, n]) => globalThis.banc.ouvrir(nom, n), [cas, N]);
  const depart = await tas();
  const releve = {};
  let avant = await comptes();
  const octets = {};
  for (const phase of PHASES) {
    await appel(phase);
    const apres = await comptes();
    releve[phase] = Object.fromEntries(
      [...NOMS_DU_LANGAGE, ...NOMS_DU_MOTEUR].map((nom) => [
        nom,
        (apres[nom] ?? 0) - (avant[nom] ?? 0),
      ]),
    );
    avant = apres;
    if (phase === 'creer') octets.vivants = (await tas()) - depart;
    if (phase === 'rappeler') octets.apresUsage = (await tas()) - depart;
    if (phase === 'detruire') octets.apresDestruction = (await tas()) - depart;
  }
  await contexte.close();
  if (erreurs.length) throw new Error(`${variante.label} : ${erreurs[0]}`);
  return { comptes: releve, octets };
}

async function compterVariante(browser, nom) {
  const absents = new Set();
  const variante = await page(`c-${nom}`, nom, {
    minify: false,
    plugins: [compteur(absents)],
  });
  const brut = {};
  for (const cas of CAS) brut[cas] = await compterCas(browser, variante, cas);
  const proprietaire = brut.proprietaire;
  const parCas = Object.fromEntries(
    CAS.slice(1).map((cas) => [
      cas,
      {
        comptes: Object.fromEntries(
          PHASES.map((phase) => [
            phase,
            Object.fromEntries(
              [...NOMS_DU_LANGAGE, ...NOMS_DU_MOTEUR]
                .map((point) => [
                  point,
                  absents.has(point)
                    ? 'absent'
                    : (brut[cas].comptes[phase][point] -
                        proprietaire.comptes[phase][point]) /
                      N,
                ])
                .filter(([, v]) => v !== 0),
            ),
          ]),
        ),
        octetsParEtat: Object.fromEntries(
          Object.entries(brut[cas].octets).map(([cle, x]) => [
            cle,
            Math.round((x - proprietaire.octets[cle]) / N),
          ]),
        ),
      },
    ]),
  );
  return { absents: [...absents], parCas };
}

/** Une passe : trois tours de chauffe puis `TOURS` tours par cas, médiane. */
async function chronometrerPasse(browser, variante) {
  const { contexte, onglet, erreurs } = await ouvrir(browser, variante);
  const releve = await onglet.evaluate(
    ({ cas, phases, n, tours }) => {
      const sortie = {};
      for (const nom of cas) {
        const essais = [];
        for (let tour = -3; tour < tours; tour++) {
          globalThis.banc.ouvrir(nom, n);
          const temps = phases.map((phase) => globalThis.banc[phase]());
          if (tour >= 0) essais.push(temps);
        }
        sortie[nom] = Object.fromEntries(
          phases.map((phase, i) => {
            const triees = essais.map((t) => t[i]).sort((a, b) => a - b);
            return [phase, triees[triees.length >> 1]];
          }),
        );
      }
      return { sortie, somme: globalThis.banc.somme() };
    },
    { cas: CAS, phases: PHASES, n: N, tours: TOURS },
  );
  await contexte.close();
  if (erreurs.length) throw new Error(`${variante.label} : ${erreurs[0]}`);
  return releve.sortie;
}

const chargeAuDebut = loadavg();
const browser = await chromium.launch();
try {
  const sortie = {
    n: N,
    passes: TEMPS ? PASSES : 0,
    tours: TOURS,
    variantes: VARIANTES,
    navigateur: browser.version(),
    comptes: {},
  };
  for (const nom of VARIANTES) {
    sortie.comptes[nom] = await compterVariante(browser, nom);
    const { parCas, absents } = sortie.comptes[nom];
    console.log(
      `\n== ${nom}${absents.length ? ` (absents : ${absents})` : ''}`,
    );
    for (const [cas, { comptes, octetsParEtat }] of Object.entries(parCas)) {
      console.log(`${cas} : octets/état ${JSON.stringify(octetsParEtat)}`);
      for (const [phase, valeurs] of Object.entries(comptes)) {
        const lus = Object.entries(valeurs).filter(([, v]) => v !== 'absent');
        if (lus.length)
          console.log(
            `  ${phase.padEnd(9)} ${lus.map(([k, v]) => `${k}=${v}`).join(' ')}`,
          );
      }
    }
  }
  if (TEMPS) {
    const pages = [];
    for (const nom of VARIANTES)
      pages.push(await page(nom, nom, { minify: 'oxc' }));
    const brut = [];
    for (let passe = 0; passe < PASSES; passe++) {
      for (const variante of passe % 2 ? [...pages].reverse() : pages)
        brut.push({
          passe,
          variante: variante.label,
          cas: await chronometrerPasse(browser, variante),
        });
      console.log(`passe ${passe + 1}/${PASSES}`);
    }
    const lu = (nom, cas, phase) =>
      brut
        .filter((r) => r.variante === nom)
        .map((r) => r.cas[cas][phase] - r.cas.proprietaire[phase]);
    sortie.temps = Object.fromEntries(
      VARIANTES.map((nom) => [
        nom,
        Object.fromEntries(
          CAS.slice(1).map((cas) => [
            cas,
            Object.fromEntries(
              PHASES.map((p) => [p, arrondi(mediane(lu(nom, cas, p)))]),
            ),
          ]),
        ),
      ]),
    );
    sortie.octetsScript = Object.fromEntries(
      pages.map((v) => [v.label, v.octets]),
    );
    sortie.brut = brut;
    console.log('\nms par millier d’états, propriétaire soustrait');
    for (const cas of CAS.slice(1))
      for (const nom of VARIANTES)
        console.log(
          `${cas.padEnd(10)} ${nom.padEnd(14)} ${PHASES.map((p) => `${p} ${sortie.temps[nom][cas][p]}`).join('  ')}`,
        );
  }
  sortie.chargeMachine = { debut: chargeAuDebut, fin: loadavg() };
  const dossier = join(here, 'mesures');
  await mkdir(dossier, { recursive: true });
  const fichier = join(
    dossier,
    `banc${process.env.NOM ? `-${process.env.NOM}` : ''}.json`,
  );
  await writeFile(fichier, JSON.stringify(sortie, null, 1) + '\n');
  console.log(`\nÉcrit : ${fichier}`);
} finally {
  await browser.close();
  await fermer();
}
