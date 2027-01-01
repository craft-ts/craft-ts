#!/usr/bin/env node
// Sonde P1, les contrôles de la règle 4, repris de P0. Aucun temps.
//   NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/etat-prod/verif.mjs
// Code 1 au moindre raté. Écrit `mesures/verif[-NOM].json`.
// C1 même DOM (parcours et trois moments), C2 « vu » avant « retirer », C3 états
// d'attente, C4 réactivité, C5 saisie refusée, C6 comptes par ligne, C7 fuites,
// C8 témoins négatifs, C9 modules du paquet.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import {
  adresse,
  domStable,
  exigerSansErreur,
  fermer,
  mesurer,
  nouvellePage,
  ouvrir,
  PARCOURS,
  parcours,
} from '../coeur/commun.mjs';
import { compteur, NOMS_DU_MOTEUR } from '../etat/commun.mjs';
import {
  construirePage,
  construireVariante,
  here,
  remplacer,
} from './commun.mjs';

const NOMS = ['main', 'temoin', 'solid', 'nus', 'prod', 'sansveille', 'fusion'];
const CRAFT = NOMS.filter((nom) => nom !== 'solid');
const NUS = ['nus'];
const PROD = ['prod', 'sansveille', 'fusion'];
const TAILLES = [0, 200];
/** La série de la part fixe : une ligne. Le parcours en demande quatre. */
const TAILLE_FIXE = 1;
/** Ce qui ne doit pas croître avec les lignes dans `nus`. */
const PAR_LIGNE = [
  'etats',
  'methodes',
  'entrees_registre',
  'methodes_rejeu',
  'injecteurs_etiquetes',
  'normalisations_adresse',
  'lecteurs_instantane',
  'facades',
];
/** Ce que l'état de production retire : rien ne doit croître avec les lignes. */
const RETIRES = [
  'entrees_registre',
  'methodes_rejeu',
  'normalisations_adresse',
  'lecteurs_instantane',
];
/** Témoin positif : de 100 à 200 lignes, au démarrage, dans `main`. */
const ATTENDUS = {
  etats: 200,
  methodes: 300,
  entrees_registre: 200,
  injecteurs_etiquetes: 500,
};
/**
 * `prod` garde les vrais états, leurs noms d'hôte et leurs étiquettes : les
 * mêmes, moins ce qui est retiré.
 */
const ATTENDUS_PROD = {
  etats: 200,
  methodes: 300,
  entrees_registre: 0,
  injecteurs_etiquetes: 500,
};
const PHASES = ['demarrage', 'aller', 'retour'];

const rates = [];
const verifier = (condition, message) => {
  if (!condition) rates.push(message);
};

/** Une variante cassée au montage attendrait sans fin. */
async function avecDelai(promesse, nom, delai = 60_000) {
  let minuteur;
  const limite = new Promise((_, refuser) => {
    minuteur = setTimeout(
      () => refuser(new Error(`${nom} : plus de ${delai / 1000} s`)),
      delai,
    );
  });
  try {
    return await Promise.race([promesse, limite]);
  } finally {
    clearTimeout(minuteur);
  }
}

/** Les noms des lectures qui diffèrent. */
const differences = (reference, autre) => {
  if (reference.length !== autre.length) return ['longueur différente'];
  return reference
    .filter(([, dom], i) => dom !== autre[i][1])
    .map(([nom]) => nom);
};

const lireParcours = (browser, variante, n, gestes = PARCOURS) =>
  avecDelai(
    parcours(browser, variante, n, gestes),
    `${variante.label} parcours N=${n}`,
  );

async function lireMoments(browser, variante, n) {
  const { doms } = await avecDelai(
    mesurer(browser, variante, n, { lire: true }),
    `${variante.label} moments N=${n}`,
  );
  return PHASES.map((moment) => [moment, doms[moment]]);
}

/** « vu 1 » et « vu 2 » cliqués avant « retirer » (V3 de la sonde C0). */
function parcoursVuAvant() {
  const vus = PARCOURS.filter(([nom]) => nom.startsWith('vu '));
  const autres = PARCOURS.filter(([nom]) => !nom.startsWith('vu '));
  const rang = autres.findIndex(([nom]) => nom === 'retirer');
  autres.splice(rang, 0, ...vus);
  return autres;
}

/** Les états d'attente : la réponse arrive 300 ms plus tard. */
async function attentes(browser, variante) {
  const { contexte, page, erreurs } = await nouvellePage(browser, 0);
  await page.addInitScript(() => {
    const immediate = window.fetch;
    window.fetch = async (...a) => {
      const reponse = await immediate(...a);
      await new Promise((done) => setTimeout(done, 300));
      return reponse;
    };
  });
  const lus = [];
  const pendant = async (nom) => {
    await page.waitForSelector('.attente');
    lus.push([nom, await page.evaluate(() => window.__dom())]);
    await page.waitForSelector('.ligne');
  };
  try {
    await page.goto(adresse(variante, 0));
    await pendant('départ');
    await page.click('.filtres button:nth-child(2)');
    await pendant('closes');
    await page.click('nav button:nth-child(2)');
    await page.waitForSelector('.brouillon');
    await page.click('nav button:nth-child(1)');
    await pendant('retour');
    exigerSansErreur(variante, erreurs);
    return lus;
  } finally {
    await contexte.close();
  }
}

const attendreArticles = (page, n) =>
  page.waitForFunction(
    (x) => document.querySelectorAll('.brouillon li').length === x,
    n,
  );
const attendreListe = (page, n) =>
  page.waitForFunction(
    (x) =>
      !document.querySelector('.brouillon') &&
      document.getElementsByClassName('ligne').length === x,
    n,
  );
const allerRetour = async (page, n) => {
  await page.click('nav button:nth-child(2)');
  await attendreArticles(page, n);
  await page.click('nav button:nth-child(1)');
  await attendreListe(page, n);
};

/** Vingt allers et retours, puis ce qui reste après ramasse-miettes forcé. */
async function fuites(browser, variante) {
  const { contexte, page, erreurs } = await ouvrir(browser, variante, 200);
  try {
    const cdp = await contexte.newCDPSession(page);
    const lire = async () => {
      await domStable(page);
      for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
      const { nodes, jsEventListeners } = await cdp.send(
        'Memory.getDOMCounters',
      );
      const { usedSize } = await cdp.send('Runtime.getHeapUsage');
      return { noeuds: nodes, ecouteurs: jsEventListeners, tas: usedSize };
    };
    await allerRetour(page, 200);
    const apresUn = await lire();
    for (let i = 0; i < 19; i++) await allerRetour(page, 200);
    const apresVingt = await lire();
    exigerSansErreur(variante, erreurs);
    return { apresUn, apresVingt };
  } finally {
    await contexte.close();
  }
}

/** Les comptes d'une construction instrumentée, chaque phase seule. */
async function compter(browser, variante, absents, n) {
  const { contexte, page, erreurs } = await ouvrir(browser, variante, n);
  try {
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
    await attendreArticles(page, n);
    const second = await lire();
    await page.click('nav button:nth-child(1)');
    await attendreListe(page, n);
    const fin = await lire();
    exigerSansErreur(variante, erreurs);
    return {
      demarrage: difference(depart, {}),
      aller: difference(second, depart),
      retour: difference(fin, second),
    };
  } finally {
    await contexte.close();
  }
}

/** Les comptes de `cles` qui croissent avec les lignes. */
const croissances = (parLigne, cles = PAR_LIGNE) =>
  PHASES.flatMap((phase) =>
    cles
      .filter((k) => parLigne[phase][k] !== 0)
      .map((k) => `${phase} ${k}=${parLigne[phase][k]}`),
  );

const valeurDuChamp = (doms, nom) =>
  doms.find(([lu]) => lu === nom)[1].match(/\.value="([^"]*)"/)?.[1];

const browser = await chromium.launch();
try {
  const sortie = {
    navigateur: browser.version(),
    doms: {},
    vuAvantRetirer: {},
    attentes: {},
    reactivite: {},
    champ: {},
    comptes: {},
    differencesParLigne: {},
    fuites: {},
    temoins: {},
    modules: {},
    octets: {},
  };

  const variantes = {};
  for (const nom of NOMS) {
    variantes[nom] = await construireVariante(nom);
    sortie.octets[nom] = variantes[nom].octets;
  }

  // C9 : les modules de chaque paquet.
  const source = await readFile(
    join(here, '../enregistrement/e1/page/main.ts.txt'),
    'utf8',
  );
  for (const nom of NOMS) {
    const ids = variantes[nom].modules.map((id) => id.split('?')[0]);
    const copies = (paquet) =>
      new Set(
        ids
          .filter((id) => id.includes(`/node_modules/${paquet}/`))
          .map((id) => id.split(`/node_modules/${paquet}/`)[0]),
      ).size;
    const lu = {
      etatNu: ids.some((id) => id.endsWith('/etat-nu.ts')),
      alienSignals: copies('alien-signals'),
      solidJs: copies('solid-js'),
    };
    if (nom === 'solid') {
      verifier(lu.solidJs === 1, `C9 solid : ${lu.solidJs} copies de solid-js`);
      verifier(!lu.etatNu, 'C9 solid : module CraftTS de la sonde');
    } else {
      verifier(lu.etatNu === NUS.includes(nom), `C9 ${nom} : etat-nu.ts`);
      verifier(
        lu.alienSignals === 1,
        `C9 ${nom} : ${lu.alienSignals} copies d'alien-signals`,
      );
      const page = ids.find((id) => id.endsWith('/main.ts'));
      lu.pageIdentique = (await readFile(page, 'utf8')) === source;
      verifier(lu.pageIdentique, `C9 ${nom} : la page diffère de celle de E1`);
    }
    sortie.modules[nom] = lu;
  }

  // C1, C2, C3.
  const main = variantes.main;
  const vuAvant = parcoursVuAvant();
  const reference = { parcours: {}, moments: {}, vu: {} };
  for (const n of TAILLES) {
    reference.parcours[n] = await lireParcours(browser, main, n);
    reference.moments[n] = await lireMoments(browser, main, n);
    reference.vu[n] = await lireParcours(browser, main, n, vuAvant);
  }
  reference.fixe = await lireMoments(browser, main, TAILLE_FIXE);
  reference.attentes = await avecDelai(
    attentes(browser, main),
    'main attentes',
  );
  verifier(
    reference.attentes.every(([, dom]) => dom.includes('Chargement…')),
    'C3 : « Chargement… » absent chez main',
  );
  const lus = { main: reference.parcours };
  for (const nom of NOMS.filter((v) => v !== 'main')) {
    const variante = variantes[nom];
    lus[nom] = {};
    sortie.doms[nom] = {};
    for (const n of TAILLES) {
      lus[nom][n] = await lireParcours(browser, variante, n);
      const paires = {
        parcours: [reference.parcours[n], lus[nom][n]],
        moments: [
          reference.moments[n],
          await lireMoments(browser, variante, n),
        ],
      };
      for (const [cle, [a, b]] of Object.entries(paires)) {
        const d = differences(a, b);
        sortie.doms[nom][`${cle} N=${n}`] = {
          lectures: a.length,
          differentes: d,
        };
        verifier(d.length === 0, `C1 ${nom} : ${cle} N=${n} : ${d}`);
      }
      // Solid est exclu de C2 : son écart est connu (la clé est la valeur).
      if (nom === 'solid') continue;
      const d = differences(
        reference.vu[n],
        await lireParcours(browser, variante, n, vuAvant),
      );
      sortie.vuAvantRetirer[`${nom} N=${n}`] = d;
      verifier(d.length === 0, `C2 ${nom} N=${n} : ${d}`);
    }
    const fixe = differences(
      reference.fixe,
      await lireMoments(browser, variante, TAILLE_FIXE),
    );
    sortie.doms[nom][`moments N=${TAILLE_FIXE}`] = {
      lectures: reference.fixe.length,
      differentes: fixe,
    };
    verifier(
      fixe.length === 0,
      `C1 ${nom} : moments N=${TAILLE_FIXE} : ${fixe}`,
    );
    const d = differences(
      reference.attentes,
      await avecDelai(attentes(browser, variante), `${nom} attentes`),
    );
    sortie.attentes[nom] = {
      lectures: reference.attentes.length,
      differentes: d,
    };
    verifier(d.length === 0, `C3 ${nom} : ${d}`);
  }

  // C4 : un clic met la ligne à jour, même avec des états nus.
  const paires = [
    ['départ', '+ ligne 1'],
    ['+ encore', '- ligne 2'],
    ['- ligne 2', 'détails 1'],
    ['retirer', 'vu 1'],
  ];
  for (const nom of NOMS) {
    for (const n of TAILLES) {
      const dom = Object.fromEntries(lus[nom][n]);
      const figes = paires.filter(([a, b]) => dom[a] === dom[b]);
      sortie.reactivite[`${nom} N=${n}`] = {
        gestes: paires.length,
        sansEffet: figes.map(([, b]) => b),
      };
      verifier(figes.length === 0, `C4 ${nom} N=${n} : sans effet ${figes}`);
      // C5 : la saisie refusée laisse le champ, la longue s'arrête à 6.
      const champ = Object.fromEntries(
        ['saisie A', 'saisie refusée', 'saisie longue'].map((geste) => [
          geste,
          valeurDuChamp(lus[nom][n], geste),
        ]),
      );
      sortie.champ[`${nom} N=${n}`] = champ;
      verifier(
        champ['saisie refusée'] === champ['saisie A'] &&
          champ['saisie longue'] === 'CMDABC',
        `C5 ${nom} N=${n} : ${JSON.stringify(champ)}`,
      );
    }
  }

  // C6 : les comptes, de 100 à 200 lignes.
  for (const nom of ['main', 'nus', ...PROD]) {
    const absents = new Set();
    const variante = await construirePage(nom, {
      label: `c-${nom}`,
      minify: false,
      plugins: [compteur(absents)],
    });
    const comptes = {};
    for (const n of [100, 200])
      comptes[n] = await avecDelai(
        compter(browser, variante, absents, n),
        `${nom} comptes N=${n}`,
      );
    const parLigne = Object.fromEntries(
      PHASES.map((phase) => [
        phase,
        Object.fromEntries(
          NOMS_DU_MOTEUR.filter((k) => !absents.has(k)).map((k) => [
            k,
            comptes[200][phase][k] - comptes[100][phase][k],
          ]),
        ),
      ]),
    );
    sortie.comptes[nom] = comptes;
    sortie.differencesParLigne[nom] = parLigne;
    verifier(absents.size === 0, `C6 ${nom} : points absents ${[...absents]}`);
    if (NUS.includes(nom))
      verifier(
        croissances(parLigne).length === 0,
        `C6 ${nom} : croît avec les lignes : ${croissances(parLigne)}`,
      );
    else if (PROD.includes(nom))
      verifier(
        croissances(parLigne, RETIRES).length === 0,
        `C6 ${nom} : reste par ligne : ${croissances(parLigne, RETIRES)}`,
      );
    if (!NUS.includes(nom))
      for (const [k, attendu] of Object.entries(
        nom === 'main' ? ATTENDUS : ATTENDUS_PROD,
      ))
        verifier(
          parLigne.demarrage[k] === attendu,
          `C6 ${nom} : témoin positif ${k}=${parLigne.demarrage[k]}, attendu ${attendu}`,
        );
  }

  // C7 : fuites.
  for (const nom of CRAFT)
    sortie.fuites[nom] = await avecDelai(
      fuites(browser, variantes[nom]),
      `${nom} fuites`,
      180_000,
    );
  const apres = (nom) => sortie.fuites[nom].apresVingt;
  for (const nom of CRAFT) {
    for (const cle of ['noeuds', 'ecouteurs'])
      verifier(
        sortie.fuites[nom].apresUn[cle] === apres(nom)[cle],
        `C7 ${nom} : ${cle} ${sortie.fuites[nom].apresUn[cle]} puis ${apres(nom)[cle]}`,
      );
    verifier(
      apres(nom).ecouteurs === apres('main').ecouteurs,
      `C7 ${nom} : écouteurs différents de main`,
    );
    verifier(
      apres(nom).tas <= apres('main').tas * 1.1,
      `C7 ${nom} : tas ${apres(nom).tas} au lieu de ${apres('main').tas}`,
    );
  }
  for (const [a, b] of [
    ['temoin', 'main'],
    ['nus', 'main'],
    ['prod', 'main'],
    ['sansveille', 'main'],
    ['fusion', 'main'],
  ])
    verifier(
      apres(a).noeuds === apres(b).noeuds,
      `C7 ${a} : ${apres(a).noeuds} nœuds, ${b} ${apres(b).noeuds}`,
    );

  // C8 : chaque témoin négatif doit différer de main, aux gestes dits.
  const temoin = async (label, nom, changements) => {
    const variante = await construirePage(nom, { label, ...changements });
    return differences(
      reference.parcours[0],
      await lireParcours(browser, variante, 0),
    );
  };
  const sansAria = await temoin('sans-aria', 'main', {
    changer: (texte) => {
      if (!texte.includes("'aria-expanded'"))
        throw new Error('sans-aria : motif absent');
      return texte.replaceAll("'aria-expanded'", "'data-craft-ote'");
    },
  });
  sortie.temoins['sans-aria'] = sansAria;
  verifier(sansAria[0] === 'départ', `C8 sans-aria : ${sansAria}`);
  for (const nom of NUS) {
    const fige = await temoin(`fige-${nom}`, nom, {
      changerNu: (texte) =>
        remplacer(texte, 'return valeur();', 'return depart;'),
    });
    sortie.temoins[`fige-${nom}`] = fige;
    verifier(fige[0] === '+ ligne 1', `C8 fige ${nom} : ${fige}`);
  }
  const saisies = ['saisie refusée', 'saisie longue'].join();
  const refus = await temoin('refus', 'main', {
    changer: (texte) => remplacer(texte, '[A-Z]{0,6}', '[A-Za-z]{0,6}'),
  });
  sortie.temoins.refus = refus;
  verifier(refus.join() === saisies, `C8 refus : ${refus}`);
  // La loupe : le contrôle des retraits, posé sur `main`, doit échouer.
  const loupe = croissances(sortie.differencesParLigne.main, RETIRES);
  sortie.temoins.loupe = loupe;
  verifier(
    loupe.length > 0,
    'C8 loupe : le contrôle des retraits passe sur main',
  );

  sortie.rates = rates;
  const dossier = join(here, 'mesures');
  await mkdir(dossier, { recursive: true });
  const fichier = join(
    dossier,
    `verif${process.env.NOM ? `-${process.env.NOM}` : ''}.json`,
  );
  await writeFile(fichier, JSON.stringify(sortie, null, 1) + '\n');

  for (const cle of [
    'doms',
    'vuAvantRetirer',
    'attentes',
    'reactivite',
    'champ',
    'fuites',
    'temoins',
    'modules',
    'octets',
  ])
    console.log(`${cle} ${JSON.stringify(sortie[cle])}`);
  for (const [nom, tailles] of Object.entries(sortie.comptes))
    for (const phase of PHASES)
      console.log(
        `comptes ${nom} ${phase} (100 / 200) ` +
          NOMS_DU_MOTEUR.filter((k) => tailles[200][phase][k] !== 0)
            .map(
              (k) => `${k}=${tailles[100][phase][k]}/${tailles[200][phase][k]}`,
            )
            .join(' '),
      );
  console.log(`Écrit : ${fichier}`);
  if (rates.length) {
    console.error(`RATÉS :\n${rates.join('\n')}`);
    process.exitCode = 1;
  } else console.log('Aucun raté.');
} finally {
  await browser.close();
  await fermer();
}
