#!/usr/bin/env node
// R2 : prouve que le code de la branche met bien les vues en réserve sur la
// page du banc. Aucune mesure de temps. Les racines viennent de preparer.mjs.
//   node apps/framework-benchmark/research/reserve/r2/controle.mjs
// Sortie 0 : les trois contrôles passent ET chaque témoin négatif échoue là où
// il doit échouer. Sortie 1 sinon. Détail : tmp/reserve-r2/controle/resultat.json
//
//   (1) pendant la réserve, le DOM de la vue est hors du document, conservé
//       dans un porteur, et c'est le même nœud qui revient ;
//   (2) pendant la réserve, aucune mutation dans la vue ;
//   (3) au retour, le DOM normalisé est celui de la référence, et l'état
//       changé pendant la réserve est là.
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { action, depot, images, ouvrir, servir } from '../commun.mjs';

const sortie = join(depot, 'tmp/reserve-r2/controle');
const racines = join(depot, 'tmp/reserve-r2/racines');
await mkdir(sortie, { recursive: true });

// Nom de la variante : racine préparée.
const VARIANTES = {
  reference: 'main',
  sans: 'branche',
  candidate: 'candidate',
  vivante: 'vivante',
  perime: 'perime',
};

// -- Une séquence, relevée sur une variante ------------------------------------

const instantane = async (page, releve, nom) =>
  releve.dom.push([nom, await page.evaluate(() => window.__bench.snapshot())]);
const retenir = (page, selecteur) =>
  page.evaluate((s) => {
    window.__vues = [...document.querySelectorAll(s)];
    window.__mutations = 0;
  }, selecteur);
/** Observe les vues retenues qui viennent de sortir du document. */
const observer = (page) =>
  page.evaluate(() => {
    const dehors = window.__vues.filter((vue) => !document.contains(vue));
    window.__dehors = dehors;
    window.__observateurs = dehors.map((vue) => {
      const o = new MutationObserver(
        (liste) => (window.__mutations += liste.length),
      );
      o.observe(vue, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      return o;
    });
  });
const compte = (page) =>
  page.evaluate(() => ({
    liaisons: window.__reserve?.liaisons,
    gelees: window.__reserve?.gelees,
    noms: { ...window.__reserve?.noms },
  }));
const etatVues = (page) =>
  page.evaluate(() => ({
    total: window.__vues.length,
    dehors: window.__dehors.length,
    // 11 : DocumentFragment. Une vue détruite n'a plus ce porteur.
    conservees: window.__dehors.filter(
      (vue) => vue.parentNode?.nodeType === 11 && vue.childElementCount > 0,
    ).length,
  }));

async function pendantReserve(page, gestes) {
  await page.evaluate(() => (window.__mutations = 0));
  const avant = await compte(page);
  await gestes();
  const apres = await compte(page);
  const mutations = await page.evaluate(() => {
    for (const o of window.__observateurs) {
      window.__mutations += o.takeRecords().length;
      o.disconnect();
    }
    return window.__mutations;
  });
  const noms = {};
  for (const [nom, n] of Object.entries(apres.noms))
    if (n !== (avant.noms[nom] ?? 0)) noms[nom] = n - (avant.noms[nom] ?? 0);
  return {
    mutations,
    liaisons:
      apres.liaisons === undefined ? null : apres.liaisons - avant.liaisons,
    gelees: apres.gelees === undefined ? null : apres.gelees - avant.gelees,
    noms,
  };
}

async function onglet(page, releve) {
  const premiereCase = () =>
    page.evaluate(
      () => window.__vues[0].querySelector('.task-toggle input').checked,
    );
  await retenir(page, '.board');
  const caseAvant = await premiereCase();
  await action(page, 'tab');
  await observer(page);
  const vues = await etatVues(page);
  const gel = await pendantReserve(page, async () => {
    await action(page, 'toggle-one');
    await action(page, 'theme');
    await action(page, 'counter');
  });
  await instantane(page, releve, 'A: pendant la réserve');
  await action(page, 'tab');
  await instantane(page, releve, 'A: retour');
  releve.onglet = {
    vues,
    gel,
    revenues: await page.evaluate(() =>
      Number(document.querySelector('.board') === window.__vues[0]),
    ),
    etatChange:
      (await page.evaluate(
        () => document.querySelector('.board .task-toggle input').checked,
      )) !== caseAvant,
  };
}

async function lignes(page, releve) {
  const voir = (rang) =>
    page.click(`tbody tr >> nth=${rang} >> .cell--actions button >> nth=0`);
  // La ligne à sélectionner doit sortir avec le filtre : elle n'est pas active.
  const partante = await page.evaluate(() =>
    [...document.querySelectorAll('tbody tr')].findIndex(
      (tr) => !tr.querySelector('.pill--active'),
    ),
  );
  await voir(partante);
  await images(page);
  await instantane(page, releve, 'B: ligne choisie');
  await retenir(page, 'tbody tr');
  await page.evaluate(
    (rang) => (window.__choisie = window.__vues[rang]),
    partante,
  );
  const selectionAvant = await page.evaluate(() =>
    window.__choisie.classList.contains('is-selected'),
  );
  const nonActives = await page.evaluate(
    () =>
      window.__vues.filter((tr) => !tr.querySelector('.pill--active')).length,
  );
  await page.click('.chip >> nth=1');
  await images(page);
  await instantane(page, releve, 'B: filtre actif');
  await observer(page);
  const vues = await etatVues(page);
  const gel = await pendantReserve(page, async () => {
    await voir(0);
    await images(page);
    await page.click('.sort-header >> nth=3 >> button');
    await images(page);
    await page.evaluate(() =>
      document.querySelector('[data-action="theme"]').click(),
    );
    await images(page);
  });
  await instantane(page, releve, 'B: pendant la réserve');
  await page.click('.chip >> nth=0');
  await images(page);
  await instantane(page, releve, 'B: retour');
  releve.lignes = {
    vues,
    nonActives,
    gel,
    revenues: await page.evaluate(
      () => window.__dehors.filter((tr) => document.contains(tr)).length,
    ),
    selectionAvant,
    // La ligne du même identifiant, rendue ou revenue.
    selectionApres: await page.evaluate(() =>
      document
        .querySelector(`tr[data-person="${window.__choisie.dataset.person}"]`)
        .classList.contains('is-selected'),
    ),
  };
}

async function detruire(browser, url, releve) {
  const session = await ouvrir(browser, url);
  const { page } = session;
  // Un aller-retour d'état pendant la réserve ne laisse pas de trace.
  for (const nom of ['tab', 'toggle-one', 'toggle-one', 'tab'])
    await action(page, nom);
  await instantane(page, releve, 'C: aller-retour d’état');
  // Détruire la page avec un onglet et des lignes en réserve.
  await page.evaluate(() => {
    window.__ligne = new WeakRef(
      [...document.querySelectorAll('tbody tr')].find(
        (tr) => !tr.querySelector('.pill--active'),
      ),
    );
    window.__tableau = new WeakRef(document.querySelector('.board'));
  });
  await action(page, 'filter');
  await action(page, 'tab');
  await action(page, 'remount');
  const cdp = await session.context.newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  releve.retenus = await page.evaluate(
    () =>
      [window.__tableau, window.__ligne].filter((ref) => ref.deref()).length,
  );
  const avant = await compte(page);
  await action(page, 'toggle-one');
  const apres = await compte(page);
  releve.liaisonsApresRemount =
    apres.liaisons === undefined ? null : apres.liaisons - avant.liaisons;
  await action(page, 'tab');
  await action(page, 'tab');
  await instantane(page, releve, 'C: après destruction');
  releve.erreurs.push(...session.erreurs);
  await session.context.close();
}

async function relever(browser, url) {
  const releve = { dom: [], erreurs: [] };
  try {
    const session = await ouvrir(browser, url);
    await onglet(session.page, releve);
    await lignes(session.page, releve);
    releve.erreurs.push(...session.erreurs);
    await session.context.close();
    await detruire(browser, url, releve);
  } catch (erreur) {
    releve.erreurs.push(String(erreur.message ?? erreur));
  }
  return releve;
}

// -- Jugement -----------------------------------------------------------------

function juger(releve, reference, temoin) {
  const echecs = { 1: [], 2: [], 3: [], page: [...releve.erreurs] };
  for (const [vue, attendues] of [
    ['onglet', 1],
    ['lignes', releve.lignes?.nonActives],
  ]) {
    const r = releve[vue];
    if (!r) {
      for (const k of [1, 2, 3]) echecs[k].push(`${vue} : non relevé`);
      continue;
    }
    if (!(attendues > 0)) echecs[1].push(`${vue} : aucune vue à sortir`);
    for (const champ of ['dehors', 'conservees', 'revenues'])
      if ((champ === 'revenues' ? r.revenues : r.vues[champ]) !== attendues)
        echecs[1].push(
          `${vue} : ${champ} ${champ === 'revenues' ? r.revenues : r.vues[champ]} au lieu de ${attendues}`,
        );
    if (r.gel.mutations !== 0)
      echecs[2].push(`${vue} : ${r.gel.mutations} mutations`);
    if (r.gel.gelees !== null) {
      if (r.gel.gelees !== 0)
        echecs[2].push(`${vue} : ${r.gel.gelees} liaisons gelées exécutées`);
      const sansVue = temoin[vue]?.gel.liaisons;
      if (r.gel.liaisons !== sansVue)
        echecs[2].push(
          `${vue} : ${r.gel.liaisons} liaisons exécutées, ${sansVue} sans la vue`,
        );
    }
  }
  if (!releve.onglet?.etatChange)
    echecs[3].push('onglet : la case changée en réserve manque au retour');
  if (!releve.lignes?.selectionAvant || releve.lignes.selectionApres)
    echecs[3].push('lignes : la sélection retirée en réserve reste au retour');
  reference.dom.forEach(([nom, html], i) => {
    if (releve.dom[i]?.[1] !== html)
      echecs[3].push(`DOM différent de la référence : ${nom}`);
  });
  if (releve.retenus !== 0)
    echecs.page.push(`${releve.retenus} vue(s) détruite(s) encore en mémoire`);
  if (
    releve.liaisonsApresRemount !== null &&
    releve.liaisonsApresRemount !== temoin.liaisonsApresRemount
  )
    echecs.page.push(
      `après destruction : ${releve.liaisonsApresRemount} liaisons, ${temoin.liaisonsApresRemount} sans réserve`,
    );
  return echecs;
}

// -- Main ---------------------------------------------------------------------

const browser = await chromium.launch({ headless: true });
const releves = {};
try {
  for (const [nom, racine] of Object.entries(VARIANTES)) {
    const serveur = await servir(
      join(racines, racine),
      join(sortie, 'dist', nom),
    );
    try {
      releves[nom] = await relever(browser, serveur.url);
    } finally {
      await serveur.close();
    }
  }
} finally {
  await browser.close();
}

const jugements = Object.fromEntries(
  Object.entries(releves).map(([nom, releve]) => [
    nom,
    juger(releve, releves.reference, releves.sans),
  ]),
);
const passe = (nom, k) => jugements[nom][k].length === 0;
const attentes = [
  ['référence : séquences sans erreur', passe('reference', 'page')],
  [
    'branche sans l’option : (3) et séquences sans erreur',
    passe('sans', 3) && passe('sans', 'page'),
  ],
  ...[1, 2, 3, 'page'].map((k) => [
    `candidate : (${k})`,
    passe('candidate', k),
  ]),
  [
    'témoin négatif, la référence détruit la vue : (1) échoue',
    !passe('reference', 1),
  ],
  [
    'témoin négatif, la branche sans l’option détruit la vue : (1) échoue',
    !passe('sans', 1),
  ],
  [
    'témoin négatif, suspension coupée : (2) échoue sur l’onglet et les lignes',
    ['onglet', 'lignes'].every(
      (vue) => releves.vivante[vue]?.gel.mutations > 0,
    ) && !passe('vivante', 2),
  ],
  [
    'témoin négatif, suspension coupée : (1) et (3) passent',
    passe('vivante', 1) && passe('vivante', 3),
  ],
  ['témoin négatif, périmés oubliés : (3) échoue', !passe('perime', 3)],
];

for (const nom of Object.keys(VARIANTES)) {
  const releve = releves[nom];
  console.log(`\n== ${nom}`);
  for (const vue of ['onglet', 'lignes'])
    if (releve[vue]) {
      const { vues, gel, revenues } = releve[vue];
      console.log(
        `  ${vue} : ${vues.dehors}/${vues.total} hors du document, ${vues.conservees} conservées, ${revenues} revenues ; ` +
          `réserve : ${gel.mutations} mutations, ${gel.liaisons ?? '?'} liaisons dont ${gel.gelees ?? '?'} gelées ${JSON.stringify(gel.noms)}`,
      );
    }
  console.log(
    `  destruction : ${releve.retenus} vue retenue, ${releve.liaisonsApresRemount ?? '?'} liaisons au toggle-one suivant`,
  );
  for (const [k, liste] of Object.entries(jugements[nom]))
    for (const echec of liste) console.log(`  échec (${k}) ${echec}`);
}
console.log('');
for (const [quoi, ok] of attentes)
  console.log(`${ok ? 'ok  ' : 'NON '} ${quoi}`);

const resume = Object.fromEntries(
  Object.entries(releves).map(([nom, { dom, ...reste }]) => [
    nom,
    { ...reste, instantanes: dom.length, echecs: jugements[nom] },
  ]),
);
const reussi = attentes.every(([, ok]) => ok);
await writeFile(
  join(sortie, 'resultat.json'),
  JSON.stringify(
    { date: new Date().toISOString(), reussi, attentes, variantes: resume },
    null,
    2,
  ) + '\n',
);
console.log(reussi ? '\nContrôles réussis.' : '\nContrôles en échec.');
process.exitCode = reussi ? 0 : 1;
