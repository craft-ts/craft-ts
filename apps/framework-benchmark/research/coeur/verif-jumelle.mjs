#!/usr/bin/env node
// Sonde C0 : la jumelle Solid fait-elle la même page que CraftTS ?
//   NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/coeur/verif-jumelle.mjs
// Sort avec le code 1 au premier raté. Écrit `mesures/verif-jumelle.json`.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import {
  adresse,
  construireSolid,
  construireVariante,
  exigerSansErreur,
  fermer,
  here,
  nouvellePage,
  PARCOURS,
  parcours,
} from './commun.mjs';

const exiger = (condition, message) => {
  if (!condition) throw new Error(message);
};
const differences = (a, b) => {
  exiger(
    a.length === b.length,
    'Les deux parcours n’ont pas la même longueur.',
  );
  return a.filter(([, dom], i) => dom !== b[i][1]).map(([nom]) => nom);
};
const extrait = (a, b) => {
  const i = a.findIndex(([, dom], k) => dom !== b[k][1]);
  const [x, y] = [a[i][1], b[i][1]];
  let j = 0;
  while (x[j] === y[j]) j++;
  const autour = (s) => s.slice(Math.max(0, j - 80), j + 120);
  return `${a[i][0]}\n  référence : ${autour(x)}\n  variante  : ${autour(y)}`;
};
const identiques = (reference, autre, titre) => {
  const rates = differences(reference, autre);
  exiger(
    rates.length === 0,
    `${titre} : ${rates.length} lectures diffèrent. ${rates.length ? extrait(reference, autre) : ''}`,
  );
};

/** Les états intermédiaires : la réponse arrive 300 ms plus tard. */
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

const browser = await chromium.launch();
try {
  const main = await construireVariante('main');
  const solid = await construireVariante('solid');
  const position = await construireVariante('solid-position');
  const resultat = { navigateur: browser.version() };

  // V1 : même DOM sur le parcours commun.
  const references = {};
  resultat.v1 = {};
  for (const n of [0, 200]) {
    references[n] = await parcours(browser, main, n);
    for (const variante of [solid, position])
      identiques(
        references[n],
        await parcours(browser, variante, n),
        `V1 ${variante.label} n=${n}`,
      );
    resultat.v1[`n=${n}`] = { lectures: references[n].length, differentes: 0 };
    console.log(`V1 n=${n} : ${references[n].length} lectures identiques`);
  }

  // V2 : états intermédiaires.
  const attendus = await attentes(browser, main);
  exiger(
    attendus.every(([, dom]) => dom.includes('Chargement…')),
    'V2 : « Chargement… » absent chez main.',
  );
  for (const variante of [solid, position])
    identiques(
      attendus,
      await attentes(browser, variante),
      `V2 ${variante.label}`,
    );
  resultat.v2 = { lectures: attendus.map(([nom]) => nom), differentes: 0 };
  console.log(`V2 : ${attendus.length} états intermédiaires identiques`);

  // V3 : la différence connue, « vu » cliqué avant « retirer ».
  const vus = PARCOURS.filter(([nom]) => nom.startsWith('vu '));
  const vusAvant = PARCOURS.filter(([nom]) => !nom.startsWith('vu '));
  vusAvant.splice(
    vusAvant.findIndex(([nom]) => nom === 'retirer'),
    0,
    ...vus,
  );
  resultat.v3 = {};
  for (const n of [0, 200]) {
    const reference = await parcours(browser, main, n, vusAvant);
    const avecFor = differences(
      reference,
      await parcours(browser, solid, n, vusAvant),
    );
    const parPosition = differences(
      reference,
      await parcours(browser, position, n, vusAvant),
    );
    const attendu = [
      'retirer',
      'saisie A',
      'saisie refusée',
      'saisie longue',
    ].join();
    exiger(avecFor.join() === attendu, `V3 n=${n} solid : ${avecFor}`);
    exiger(
      parPosition.length === 0,
      `V3 n=${n} solid-position : ${parPosition}`,
    );
    resultat.v3[`n=${n}`] = { solid: avecFor, solidPosition: parPosition };
    console.log(
      `V3 n=${n} : solid diffère sur ${avecFor.length} lectures, solid-position sur 0`,
    );
  }

  // V4 : témoin de sensibilité, un texte de ligne changé.
  const faussee = await construireSolid('solid-faussee', {
    remplacements: [['>Expédier</button>', '>Expedier</button>']],
  });
  const vues = differences(references[0], await parcours(browser, faussee, 0));
  exiger(vues.length > 0, 'V4 : la comparaison ne voit pas un texte changé.');
  resultat.v4 = { lecturesDifferentes: vues.length };
  console.log(`V4 : texte changé vu sur ${vues.length} lectures`);

  // V5 : le champ contrôlé après les trois saisies.
  const champ = (doms) =>
    doms
      .find(([nom]) => nom === 'saisie longue')[1]
      .match(/\.value="([^"]*)"/)[1];
  resultat.v5 = {};
  for (const variante of [main, solid, position])
    resultat.v5[variante.label] = champ(await parcours(browser, variante, 0));
  exiger(
    Object.values(resultat.v5).every((v) => v === 'CMDABC'),
    `V5 : ${JSON.stringify(resultat.v5)}`,
  );
  console.log(`V5 : champ ${JSON.stringify(resultat.v5)}`);

  // V6 : une seule copie de solid-js, en version de production.
  resultat.v6 = {};
  for (const variante of [solid, position]) {
    const modules = variante.modules.filter((id) =>
      /node_modules\/(solid-js|@solidjs)\//.test(id),
    );
    const copies = new Set(
      modules
        .filter((id) => id.includes('/node_modules/solid-js/'))
        .map((id) => id.split('/node_modules/solid-js/')[0]),
    );
    exiger(copies.size === 1, `V6 : ${copies.size} copies de solid-js.`);
    exiger(
      modules.some((id) => id.endsWith('/solid-js/dist/solid.js')) &&
        !modules.some((id) => /\/dev\.js$/.test(id)),
      `V6 : ${modules.join(', ')}`,
    );
    resultat.v6[variante.label] = modules.map((id) =>
      id.slice(id.indexOf('/node_modules/') + '/node_modules/'.length),
    );
  }
  console.log(`V6 : ${resultat.v6.solid.join(', ')}`);

  resultat.octets = Object.fromEntries(
    [main, solid, position].map((v) => [v.label, v.octets]),
  );
  await mkdir(join(here, 'mesures'), { recursive: true });
  await writeFile(
    join(here, 'mesures/verif-jumelle.json'),
    JSON.stringify(resultat, null, 2) + '\n',
  );
  console.log('Tout passe.');
} finally {
  await browser.close();
  await fermer();
}
