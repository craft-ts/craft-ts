#!/usr/bin/env node
// Sonde C0 : les retraits et les variantes de page font-ils la même page que le
// moteur actuel ?
//   NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/coeur/verif-retraits.mjs
// R1 retraits : parcours entier et trois moments, à N=0 et N=200.
// R2 ordre inverse (« vu » avant « retirer »), bornes.
// R3 variantes de page : trois moments, à N=0 et N=200 ; parcours entier quand
//    la variante garde ses boutons.
// R4 comptes, et chaque retrait annule bien le sien.
// R5 témoins de sensibilité.
// R6 fuites : vingt allers et retours, ramasse-miettes forcé.
// Toutes les vérifications tournent ; le script sort avec le code 1 si l'une a
// raté. Écrit `mesures/verif-retraits.json`.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

process.env.ESPACE ||= 'verif-retraits';
const commun = await import('./commun.mjs');
const { CONFIGURATIONS, greffonDe, greffonDeRemplacements } = await import(
  './retraits.mjs'
);
const { sourceDe, VARIANTES } = await import('./variantes-page.mjs');
const {
  allerSur,
  revenirDe,
  compter,
  construireComptee,
  lireComptes,
  afficherComptes,
} = await import('./comptes.mjs');

const TAILLES = [0, 200];
const rates = [];
const rapport = { rates };
const verifier = (condition, message) => {
  if (condition) return true;
  rates.push(message);
  console.log(`RATÉ  ${message}`);
  return false;
};

// --- Les parcours ----------------------------------------------------------

const rang = (nom) => commun.PARCOURS.findIndex(([n]) => n === nom);
/** « vu 1 » et « vu 2 » avant « retirer », au lieu d'après. */
const INVERSE = [...commun.PARCOURS];
INVERSE.splice(rang('retirer'), 0, ...INVERSE.splice(rang('vu 1'), 2));

const browser = await chromium.launch();

/** Les noms des lectures qui diffèrent ; une erreur de page compte. */
async function ecarts(variante, n, reference, gestes) {
  const lus = await commun.parcours(browser, variante, n, gestes);
  if (lus.length !== reference.length) return ['longueur du parcours'];
  return reference
    .filter(([, dom], i) => dom !== lus[i][1])
    .map(([nom]) => nom);
}

async function moments(variante, n) {
  const { doms } = await commun.mesurer(browser, variante, n, { lire: true });
  return doms;
}

async function comparer(nom, variante, references, { entier }) {
  const lignes = {};
  for (const n of TAILLES) {
    const titre = `${nom} N=${n}`;
    try {
      const lus = await moments(variante, n);
      const differents = Object.keys(references[n].moments).filter(
        (m) => lus[m] !== references[n].moments[m],
      );
      verifier(
        differents.length === 0,
        `${titre} : DOM différent aux moments ${differents}`,
      );
      let parcours = 'sans objet';
      if (entier) {
        parcours = await ecarts(variante, n, references[n].parcours);
        verifier(
          parcours.length === 0,
          `${titre} : DOM différent aux gestes ${parcours}`,
        );
      }
      lignes[n] = { moments: differents, parcours };
    } catch (error) {
      verifier(false, `${titre} : ${error.message.slice(0, 300)}`);
      lignes[n] = { erreur: error.message.slice(0, 300) };
    }
  }
  return lignes;
}

// --- R5 : des retraits faux ------------------------------------------------

/** Ne pose plus `aria-expanded` : R1 doit le voir. */
const FAUX_ATTRIBUT = [
  [
    'faux-aria',
    'libs/component/src/lib/render/interpreter/element-attributes.ts',
    `    renderer.setAttribute(element, key, value === true ? '' : String(value));`,
    `    if (key !== 'aria-expanded')
      renderer.setAttribute(element, key, value === true ? '' : String(value));`,
  ],
];
/** Ne délie plus les éléments détruits, qui restent retenus : R6 doit le voir. */
const FAUSSE_FUITE = [
  [
    'fausse-fuite',
    'libs/core/src/lib/craft-replay-target.ts',
    `  const tree = record.tree;
  if (!tree) return;`,
    `  const tree = record.tree;
  if (!tree || record) return;`,
  ],
];

// --- R6 : fuites -----------------------------------------------------------

async function etatMemoire(page, cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  await page.waitForTimeout(100);
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters');
  return { tas: usedSize, noeuds: nodes, ecouteurs: jsEventListeners };
}

/** La mémoire après 0, 1, 10 et 20 allers et retours, sur la liste. */
async function fuites(variante, { comptee = false } = {}, n = 200) {
  const { contexte, page, erreurs } = await commun.ouvrir(browser, variante, n);
  try {
    const cdp = await contexte.newCDPSession(page);
    await commun.domStable(page);
    const releves = {};
    let faits = 0;
    for (const jalon of [0, 1, 10, 20]) {
      for (; faits < jalon; faits++) {
        await allerSur(page, n);
        await revenirDe(page, n);
      }
      releves[jalon] = await etatMemoire(page, cdp);
      if (comptee) {
        const c = await lireComptes(page);
        releves[jalon].effetsVivants = c.effets_crees - c.effets_arretes;
        releves[jalon].injecteursVivants = c.injecteurs - c.injecteurs_detruits;
      }
    }
    commun.exigerSansErreur(variante, erreurs);
    return releves;
  } finally {
    await contexte.close();
  }
}

try {
  // Références : le moteur actuel.
  const main = await commun.construireCraft('main');
  const references = {};
  for (const n of TAILLES)
    references[n] = {
      parcours: await commun.parcours(browser, main, n),
      inverse: await commun.parcours(browser, main, n, INVERSE),
      moments: await moments(main, n),
    };
  rapport.lectures = references[0].parcours.length;
  console.log(`Référence : ${rapport.lectures} lectures, N=0 et N=200.`);

  console.log('\nR1 retraits');
  rapport.retraits = {};
  for (const nom of ['temoin', ...CONFIGURATIONS]) {
    const variante = await commun.construireCraft(nom, {
      plugins: nom === 'temoin' ? [] : [greffonDe(nom)],
    });
    rapport.retraits[nom] = await comparer(nom, variante, references, {
      entier: true,
    });
    console.log(`  ${nom} : fait`);
    if (nom === 'borne' || nom === 'borne-stricte')
      for (const n of TAILLES) {
        const lus = await ecarts(variante, n, references[n].inverse, INVERSE);
        verifier(lus.length === 0, `R2 ${nom} N=${n}, ordre inverse : ${lus}`);
        rapport.retraits[nom][n].inverse = lus;
      }
  }

  console.log('\nR3 variantes de page');
  rapport.pages = {};
  for (const [nom, { boutons = false }] of Object.entries(VARIANTES)) {
    const variante = await commun.construireCraft(`page-${nom}`, {
      page: sourceDe(nom),
    });
    rapport.pages[nom] = await comparer(`page-${nom}`, variante, references, {
      entier: boutons,
    });
    console.log(`  page-${nom} : fait`);
  }

  console.log('\nR4 comptes');
  const comptes = {};
  for (const nom of [
    'main',
    ...CONFIGURATIONS,
    ...Object.keys(VARIANTES).map((v) => `page-${v}`),
  ])
    comptes[nom] = await compter(browser, await construireComptee(nom), 200);
  rapport.comptes = comptes;
  afficherComptes({ main: comptes.main, borne: comptes.borne });
  // Chaque retrait annule son compte, seul comme dans la borne.
  const PHASES = ['demarrage', 'aller', 'retour'];
  const nul = (configuration, compte, plafond = 0) => {
    for (const phase of PHASES) {
      const x = comptes[configuration][phase][compte];
      verifier(
        x <= plafond,
        `R4 ${configuration} ${phase} : ${compte} = ${x}, attendu <= ${plafond}`,
      );
    }
  };
  for (const c of ['sans-registre', 'borne', 'borne-stricte']) {
    nul(c, 'entrees_registre');
    nul(c, 'effets_changeWatch');
    nul(c, 'normalisations_adresse');
  }
  for (const c of ['sans-methodes', 'borne', 'borne-stricte'])
    nul(c, 'methodes_rejeu');
  for (const c of ['sans-liens', 'borne', 'borne-stricte'])
    nul(c, 'liens_rejeu');
  // Il reste la racine et ce qui ne passe pas par la fonction coupée.
  for (const c of ['sans-identite', 'borne', 'borne-stricte'])
    nul(c, 'identites', 2);
  for (const c of ['sans-instantanes', 'borne', 'borne-stricte'])
    nul(c, 'lecteurs_instantane_etat');
  for (const c of ['sans-enveloppes', 'borne', 'borne-stricte']) {
    nul(c, 'recherches_enveloppe');
    nul(c, 'recherches_observateur');
    nul(c, 'recherches_enveloppe_service');
  }
  // Les retraits ne changent rien à ce que la page crée.
  for (const nom of CONFIGURATIONS)
    for (const phase of PHASES)
      for (const compte of ['etats', 'methodes', 'composants', 'elements'])
        verifier(
          comptes[nom][phase][compte] === comptes.main[phase][compte],
          `R4 ${nom} ${phase} : ${compte} diffère de main`,
        );
  // La réécriture v0 crée ce que crée la page d'origine.
  for (const phase of PHASES)
    for (const [compte, x] of Object.entries(comptes.main[phase]))
      verifier(
        comptes['page-v0-reecrite'][phase][compte] === x,
        `R4 page-v0-reecrite ${phase} : ${compte} diffère de main`,
      );

  console.log('\nR5 témoins de sensibilité');
  const fauxAttribut = await commun.construireCraft('faux-aria', {
    plugins: [greffonDeRemplacements(FAUX_ATTRIBUT, 'faux-aria')],
  });
  rapport.temoins = {
    attribut: await ecarts(fauxAttribut, 0, references[0].parcours),
  };
  verifier(
    rapport.temoins.attribut.length > 0,
    'R5 : un retrait qui ne pose pas aria-expanded passe inaperçu',
  );
  console.log(`  faux-aria : ${rapport.temoins.attribut.length} lectures vues`);

  console.log('\nR6 fuites (N=200)');
  rapport.fuites = {};
  const borne = await commun.construireCraft('borne', {
    plugins: [greffonDe('borne')],
  });
  for (const [nom, variante] of [
    ['main', main],
    ['main bis', main],
    ['borne', borne],
  ])
    rapport.fuites[nom] = await fuites(variante);
  for (const nom of ['main', 'borne'])
    rapport.fuites[`${nom} comptée`] = await fuites(
      await construireComptee(nom),
      { comptee: true },
    );
  rapport.fuites['fausse fuite'] = await fuites(
    await commun.construireCraft('fausse-fuite', {
      plugins: [greffonDeRemplacements(FAUSSE_FUITE, 'fausse-fuite')],
    }),
  );
  for (const [nom, releves] of Object.entries(rapport.fuites))
    for (const [jalon, r] of Object.entries(releves))
      console.log(
        `  ${nom.padEnd(22)} ${String(jalon).padStart(2)} AR  tas ${(r.tas / 1e6).toFixed(2)} Mo  noeuds ${r.noeuds}  écouteurs ${r.ecouteurs}` +
          (r.effetsVivants === undefined
            ? ''
            : `  effets vivants ${r.effetsVivants}  injecteurs vivants ${r.injecteursVivants}`),
      );
  const f = rapport.fuites;
  // La croissance du 1er au 20e aller-retour. Le premier remplit les caches.
  const croissance = (nom) => f[nom][20].tas - f[nom][1].tas;
  verifier(
    croissance('borne') <= Math.max(0, croissance('main')) + 500_000,
    `R6 : le tas de borne croît de ${croissance('borne')} octets, main de ${croissance('main')}`,
  );
  for (const jalon of [10, 20])
    for (const cle of ['noeuds', 'ecouteurs'])
      verifier(
        f.borne[jalon][cle] - f.borne[1][cle] <=
          f.main[jalon][cle] - f.main[1][cle],
        `R6 : ${cle} de borne croît plus que main à ${jalon} AR`,
      );
  // `main` perd lui-même un effet par aller-retour (la requête) : la borne est
  // comparée à `main`, pas à zéro.
  for (const cle of ['effetsVivants', 'injecteursVivants']) {
    const gagnes = (nom) => f[nom][20][cle] - f[nom][1][cle];
    rapport.fuites[`${cle} gagnés du 1er au 20e AR`] = {
      main: gagnes('main comptée'),
      borne: gagnes('borne comptée'),
    };
    verifier(
      gagnes('borne comptée') <= gagnes('main comptée'),
      `R6 : ${cle} de borne croît plus que main`,
    );
  }
  verifier(
    croissance('fausse fuite') > Math.max(0, croissance('main')) + 500_000 &&
      f['fausse fuite'][20].noeuds > f['fausse fuite'][1].noeuds,
    'R6 : des éléments jamais déliés passent inaperçus',
  );
} finally {
  await browser.close();
  await commun.fermer();
  const dossier = join(commun.here, 'mesures');
  await mkdir(dossier, { recursive: true });
  await writeFile(
    join(dossier, 'verif-retraits.json'),
    JSON.stringify(rapport, null, 2) + '\n',
  );
}
console.log(rates.length ? `\n${rates.length} ratés` : '\nAucun raté');
if (rates.length) process.exitCode = 1;
