#!/usr/bin/env node
// Les contrôles de la sonde E1, sur la page « Commandes » : le mode rapide
// élargi donne-t-il le même DOM, les mêmes adresses et la même session que le
// moteur actuel ? Sort en code 1 au premier contrôle raté. Aucun temps n'est
// relevé ici.
//   NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... node \
//     apps/framework-benchmark/research/enregistrement/e1/verif.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { requireProduction } from '../../../production-only.mjs';
import { construire, fermerServeurs, here, reponse, tmp } from './commun.mjs';

requireProduction();
const sessions = join(tmp, 'sessions');
const mesures = join(here, 'mesures');
await mkdir(sessions, { recursive: true });
await mkdir(mesures, { recursive: true });

// -- Parcours ------------------------------------------------------------------

const clic =
  (nom, k = 0) =>
  (page) =>
    page.locator(`#mount [data-craft-name="${nom}"]`).nth(k).click();
const champ = (page) => page.locator('#mount input');

/** 20 gestes, toutes les cibles adressables. */
const STABLE = [
  ['plus ligne 2', clic('plus', 1)],
  ['plus ligne 2 bis', clic('plus', 1)],
  ['plus ligne 4', clic('plus', 3)],
  ['moins ligne 1', clic('moins', 0)],
  ['details ligne 2', clic('details', 1)],
  ['plus ligne 2, détail ouvert', clic('plus', 1)],
  ['expedier ligne 3', clic('expedier', 2)],
  ['filtre closes', clic('filtre-closes')],
  ['details close 1', clic('details', 0)],
  ['plus close 2', clic('plus', 1)],
  ['vers brouillon', clic('nav-brouillon')],
  [
    'tape A',
    async (page) => {
      await champ(page).press('End');
      await champ(page).press('A');
    },
  ],
  ['tape 3 refusé', (page) => champ(page).press('3')],
  ['remplit refusé', (page) => champ(page).fill('trop')],
  ['remplit ENCRE', (page) => champ(page).fill('ENCRE')],
  ['ajouter', clic('ajouter')],
  ['vers commandes', clic('nav-commandes')],
  ['plus au retour', clic('plus', 0)],
  // Au retour le service est neuf, le filtre vaut « ouvertes » : c'est
  // « closes » qui relance une requête.
  ['filtre closes au retour', clic('filtre-closes')],
  ['plus close 2 au retour', clic('plus', 1)],
];
/** Les cinq gestes sur la liste dont les clés valent les positions. */
const INSTABLES = [
  ['voir article 2 [unstable]', clic('voir', 1)],
  ['voir article 2 bis [unstable]', clic('voir', 1)],
  ['voir article 4 [unstable]', clic('voir', 3)],
  ['retirer le premier', clic('retirer')],
  ['voir article 1 [unstable]', clic('voir', 0)],
];
const apresAjouter = STABLE.findIndex(([nom]) => nom === 'ajouter') + 1;
/** 25 gestes. */
const ENTIER = [
  ...STABLE.slice(0, apresAjouter),
  ...INSTABLES,
  ...STABLE.slice(apresAjouter),
];
const PARCOURS = { stable: STABLE, entier: ENTIER };
/** Les gestes après lesquels le champ doit encore valoir `CMDA`. */
const REFUSES = ['tape 3 refusé', 'remplit refusé'];

// -- Page ----------------------------------------------------------------------

const browser = await chromium.launch();

/** Une page neuve ; `appels` compte les requêtes servies. */
async function ouvrir(variante, sonde = '1') {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const errors = [];
  const appels = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route(/\/api\/commandes\?/, async (route) => {
    appels.push(route.request().url());
    await new Promise((done) => setTimeout(done, 60));
    await route.fulfill(reponse(route.request().url())).catch(() => undefined);
  });
  await page.goto(`${variante.url}?sonde=${sonde}`);
  try {
    await page.waitForFunction(
      () =>
        window.__sonde &&
        document.querySelector('.ligne') &&
        !document.querySelector('.attente'),
    );
  } catch {
    throw new Error(`${variante.label} : ${errors[0] ?? 'page non montée'}`);
  }
  await page.waitForTimeout(40);
  const fermer = async () => {
    if (errors.length) throw new Error(`${variante.label} : ${errors[0]}`);
    await context.close();
  };
  return { page, errors, appels, fermer };
}

const lire = (page, nom) =>
  page.evaluate(
    (nom) => ({
      nom,
      dom: window.__bench.snapshot(),
      adresses: window.__sonde.adresses(),
      etats: window.__sonde.etats(),
      reperes: window.__sonde.reperesMoteur(),
      champ: document.querySelector('#mount input')?.value,
      sequence:
        JSON.parse(window.__sonde.session()).events.at(-1)?.sequence ?? 0,
    }),
    nom,
  );

/** Un enregistrement : gestes réels, et l'état de la page après chacun. */
async function enregistrer(variante, parcours, sonde = '1') {
  const { page, errors, fermer } = await ouvrir(variante, sonde);
  const lectures = [await lire(page, 'montage')];
  let arret;
  try {
    for (const [nom, geste] of PARCOURS[parcours]) {
      await geste(page);
      await page.waitForTimeout(40);
      await page.waitForFunction(() => !document.querySelector('.attente'));
      await page.waitForTimeout(40);
      lectures.push(await lire(page, nom));
    }
  } catch (error) {
    arret = String(error).slice(0, 300);
  }
  const json = await page.evaluate(() => window.__sonde.session());
  if (arret) throw new Error(`${variante.label} : ${errors[0] ?? arret}`);
  await fermer();
  return { lectures, json };
}

// -- Comparaisons ---------------------------------------------------------------

/** La première différence entre deux listes, avec les deux chaînes. */
function premiere(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) return { rang: i, complet: a[i], autre: b[i] };
}

/** DOM, adresses et états, geste par geste. */
function comparerLectures(reference, candidate) {
  const result = {
    lectures: reference.lectures.length,
    adressesComparees: 0,
    etatsComparees: 0,
    domDifferents: [],
    adressesDifferentes: [],
    etatsDifferents: [],
  };
  reference.lectures.forEach((a, i) => {
    const b = candidate.lectures[i];
    result.adressesComparees += Math.max(a.adresses.length, b.adresses.length);
    result.etatsComparees += Math.max(a.etats.length, b.etats.length);
    if (a.dom !== b.dom) {
      result.domDifferents.push(a.nom);
      result.premierDom ??= { etape: a.nom, complet: a.dom, autre: b.dom };
    }
    for (const [key, list] of [
      ['adresses', result.adressesDifferentes],
      ['etats', result.etatsDifferents],
    ]) {
      const diff = premiere(a[key], b[key]);
      if (!diff) continue;
      list.push(a.nom);
      result[key === 'adresses' ? 'premiereAdresse' : 'premierEtat'] ??= {
        etape: a.nom,
        ...diff,
      };
    }
  });
  return result;
}

/** `hover` et `scroll` : leur entrelacement dépend du navigateur. */
const MOBILES = new Set(['hover', 'scroll']);

/**
 * Horodatages et graine retirés ; identifiants remplacés par leur rang. Les
 * numéros d'instance des adresses restent : aucune tolérance.
 */
function normaliser(json) {
  const session = JSON.parse(json);
  const removed = new Set([
    'timestamp',
    'elapsedMs',
    'exportedAt',
    'startedAt',
    'endedAt',
    'startUrl',
    'randomSeed',
    'sequence',
  ]);
  const identifiers = new Set(['id', 'correlationId', 'operationId']);
  const horsOrdre = new Set(
    session.events
      .filter((e) => e.kind === 'performance' || MOBILES.has(e.kind))
      .map((e) => e.id),
  );
  const events = session.events.filter((e) => !horsOrdre.has(e.id));
  const mobiles = session.events.filter((e) => MOBILES.has(e.kind));
  const ranks = new Map();
  const collect = (value) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (identifiers.has(key) && typeof child === 'string') {
        if (!ranks.has(child)) ranks.set(child, `#${ranks.size}`);
      } else collect(child);
    }
  };
  collect(events);
  collect(session.clips);
  const clean = (value) => {
    if (typeof value === 'string')
      return (
        ranks.get(value) ?? value.replace(/127\.0\.0\.1:\d+/g, '127.0.0.1:PORT')
      );
    if (Array.isArray(value))
      return value.filter((v) => !horsOrdre.has(v)).map(clean);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !removed.has(key))
        .map(([key, child]) => [key, clean(child)]),
    );
  };
  const { events: _events, ...head } = session;
  return {
    head: clean(head),
    events: clean(events),
    // Leur contenu seul, trié : ni ordre ni identifiants.
    mobiles: mobiles
      .map(
        ({
          id: _id,
          correlationId: _correlationId,
          operationId: _operationId,
          ...rest
        }) => JSON.stringify(clean(rest)),
      )
      .sort(),
  };
}

function differencesEntre(complet, rapide) {
  const a = normaliser(complet);
  const b = normaliser(rapide);
  const differences = [];
  const walk = (path, x, y) => {
    if (Object.is(x, y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      for (const key of new Set([...Object.keys(x), ...Object.keys(y)]))
        walk(`${path}.${key}`, x[key], y[key]);
      return;
    }
    differences.push({ path, complet: x, rapide: y });
  };
  walk('head', a.head, b.head);
  walk('events', a.events, b.events);
  walk('mobiles', a.mobiles, b.mobiles);
  return differences;
}

const sortes = (json) => {
  const kinds = {};
  for (const e of JSON.parse(json).events)
    kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  return kinds;
};

// -- Rejeu par le moteur actuel ---------------------------------------------------

/** Le journal sans les numéros de séquence, propres à une session. */
const sansSequences = (journal) =>
  journal.map(({ type, m }) =>
    `${type} ${m}`
      .replace(/^restauration \d+ /, 'restauration ')
      .replace(/\b(sequence|séquence|event|step) #?\d+/gi, '$1 N'),
  );

async function rejouer(complet, record) {
  const { page, errors, appels, fermer } = await ouvrir(complet);
  const avant = appels.length;
  const replay = await page.evaluate(
    (s) => window.__sonde.rejouer(s),
    record.json,
  );
  const pendantRejeu = appels.length - avant;
  const erreursPage = [...errors];
  errors.length = 0;
  await fermer();
  const sequences = new Map(
    JSON.parse(record.json).events.map((e) => [e.id, e.sequence]),
  );
  const [initial, ...apres] = record.lectures;
  const domDifferents = [];
  const sansPas = [];
  let premierDom;
  if (replay.initial !== initial.dom) domDifferents.push('montage');
  let previous = initial.sequence;
  for (const geste of apres) {
    if (
      !replay.etapes.some((step) => {
        const sequence = sequences.get(step.id);
        return sequence > previous && sequence <= geste.sequence;
      })
    )
      sansPas.push(geste.nom);
    const last = replay.etapes
      .filter((step) => sequences.get(step.id) <= geste.sequence)
      .at(-1);
    const dom = last?.dom ?? replay.initial;
    if (dom !== geste.dom) {
      domDifferents.push(geste.nom);
      premierDom ??= { etape: geste.nom, enregistre: geste.dom, rejoue: dom };
    }
    previous = geste.sequence;
  }
  const of = (type) => replay.journal.filter((entry) => entry.type === type);
  const result = {
    gestes: apres.length,
    etapes: replay.total,
    jouees: replay.jouees,
    domDifferents,
    gestesSansPas: sansPas,
    ecarts: replay.etapes.filter((step) => step.ecart).length,
    erreurs: of('erreur').length + erreursPage.length,
    alertes: of('alerte').length,
    restaurations: of('restauration').length,
    requetesPendantRejeu: pendantRejeu,
    requetesAuMontage: avant,
    domFinalEgal:
      (replay.etapes.at(-1)?.dom ?? replay.initial) === apres.at(-1).dom,
    premierDom,
    premierEcart: JSON.stringify(
      replay.etapes.find((step) => step.ecart)?.ecart,
    )?.slice(0, 600),
    premiereErreur: (of('erreur')[0]?.m ?? erreursPage[0])?.slice(0, 600),
    journal: sansSequences(replay.journal),
  };
  result.passe =
    result.jouees === result.etapes &&
    !domDifferents.length &&
    !sansPas.length &&
    !result.ecarts &&
    !result.erreurs &&
    !result.alertes &&
    !result.restaurations;
  return result;
}

// -- Contrôles ------------------------------------------------------------------

const rapport = {
  gestes: { stable: STABLE.length, entier: ENTIER.length },
  noms: { stable: STABLE.map(([n]) => n), entier: ENTIER.map(([n]) => n) },
};
const ecrire = () =>
  writeFile(
    join(mesures, 'verif.json'),
    JSON.stringify(rapport, null, 2) + '\n',
  );
async function exiger(condition, message, detail) {
  console.log(`${condition ? 'ok   ' : 'ÉCHEC'} ${message}`);
  if (condition) return;
  if (detail !== undefined) console.log(JSON.stringify(detail, null, 2));
  rapport.echec = { message, detail };
  await ecrire();
  throw new Error(message);
}
const garder = (name, json) => writeFile(join(sessions, `${name}.json`), json);

try {
  const complet = await construire('complet', 'complet');
  const rapide = await construire('rapide', 'rapide');

  // Enregistrements : les deux parcours, sans et avec corrélation.
  const records = {};
  for (const parcours of ['stable', 'entier'])
    for (const sonde of ['1', 'corr']) {
      const key = `${parcours}${sonde === 'corr' ? '-corr' : ''}`;
      records[key] = {
        complet: await enregistrer(complet, parcours, sonde),
        rapide: await enregistrer(rapide, parcours, sonde),
      };
      await garder(`complet-${key}`, records[key].complet.json);
      await garder(`rapide-${key}`, records[key].rapide.json);
    }

  rapport.r2 = {};
  rapport.r3 = {};
  rapport.r4 = {};
  for (const [key, { complet: a, rapide: b }] of Object.entries(records)) {
    // R2 : le mode rapide monte tout lui-même. (Toute erreur de page a déjà
    // arrêté l'enregistrement.)
    const reperes = {
      completMin: Math.min(...a.lectures.map((l) => l.reperes)),
      rapideMax: Math.max(...b.lectures.map((l) => l.reperes)),
    };
    rapport.r2[key] = reperes;
    await exiger(
      reperes.completMin > 0 && reperes.rapideMax === 0,
      `R2 ${key} : repères de l'interpréteur, au moins ${reperes.completMin} en complet, au plus ${reperes.rapideMax} en rapide`,
    );
    const lectures = comparerLectures(a, b);
    // R3 : même DOM, et la saisie refusée l'est vraiment (contrôle non vide).
    const champs = REFUSES.map((nom) => [
      a.lectures.find((l) => l.nom === nom).champ,
      b.lectures.find((l) => l.nom === nom).champ,
    ]);
    rapport.r3[key] = {
      lectures: lectures.lectures,
      domDifferents: lectures.domDifferents,
      champApresRefus: champs,
    };
    await exiger(
      !lectures.domDifferents.length,
      `R3 ${key} : ${lectures.lectures} lectures, ${lectures.domDifferents.length} DOM différents`,
      lectures.premierDom,
    );
    await exiger(
      champs.flat().every((v) => v === 'CMDA'),
      `R3 ${key} : le champ vaut « CMDA » après les deux saisies refusées (${champs.flat().join(', ')})`,
    );
    // R4a : adresses des éléments et des états, chaînes entières.
    await exiger(
      !lectures.adressesDifferentes.length && !lectures.etatsDifferents.length,
      `R4a ${key} : ${lectures.adressesComparees} adresses d'éléments et ${lectures.etatsComparees} adresses d'états comparées, ${lectures.adressesDifferentes.length} et ${lectures.etatsDifferents.length} lectures différentes`,
      [lectures.premiereAdresse, lectures.premierEtat],
    );
    // R4b : les deux enregistrements, sans tolérance.
    const differences = differencesEntre(a.json, b.json);
    rapport.r4[key] = {
      adressesComparees: lectures.adressesComparees,
      etatsComparees: lectures.etatsComparees,
      exempleEtats: b.lectures[0].etats,
      evenements: sortes(b.json),
      differences: differences.length,
    };
    await exiger(
      differences.length === 0,
      `R4b ${key} : ${JSON.parse(a.json).events.length} et ${JSON.parse(b.json).events.length} événements, ${differences.length} différences`,
      differences.slice(0, 5),
    );
  }

  // R5 : rejeu par le moteur actuel des sessions des deux modes.
  rapport.r5 = {};
  for (const source of ['complet', 'rapide']) {
    const result = await rejouer(complet, records.stable[source]);
    rapport.r5[`stable-${source}`] = result;
    await exiger(
      result.passe,
      `R5 stable, session ${source} : ${result.jouees}/${result.etapes} étapes, ${result.domDifferents.length} DOM différents, ${result.ecarts} écarts, ${result.erreurs} erreurs, ${result.alertes} alertes, ${result.restaurations} restaurations`,
      result,
    );
  }
  for (const source of ['complet', 'rapide']) {
    const result = await rejouer(complet, records.entier[source]);
    rapport.r5[`entier-${source}`] = result;
    await exiger(
      result.jouees === result.etapes &&
        !result.domDifferents.length &&
        !result.gestesSansPas.length &&
        !result.ecarts &&
        !result.erreurs,
      `R5 entier, session ${source} : ${result.jouees}/${result.etapes} étapes, ${result.domDifferents.length} DOM différents, journal de ${result.journal.length} entrées (${result.alertes} alertes, ${result.restaurations} restaurations)`,
      result,
    );
  }
  {
    const a = rapport.r5['entier-complet'].journal;
    const b = rapport.r5['entier-rapide'].journal;
    await exiger(
      a.length > 0 && !premiere(a, b),
      `R5 entier : même journal pour les deux sessions (${a.length} et ${b.length} entrées)`,
      premiere(a, b),
    );
  }

  // R5, requête et route : elles sont dans la session et dans le rejeu.
  rapport.r5.requeteEtRoute = {};
  for (const parcours of ['stable', 'entier'])
    for (const source of ['complet', 'rapide']) {
      const { events } = JSON.parse(records[parcours][source].json);
      const debut = events.find((e) => e.kind === 'dom').sequence;
      const apres = events.filter((e) => e.sequence > debut);
      const lancees = new Set(
        apres
          .filter(
            (e) =>
              e.kind === 'http' &&
              e.phase === 'started' &&
              e.payload?.source === 'browser-fetch',
          )
          .map((e) => e.operationId),
      );
      const releve = {
        requetesTerminees: apres.filter(
          (e) =>
            e.kind === 'http' &&
            e.phase === 'succeeded' &&
            lancees.has(e.operationId),
        ).length,
        routes: apres.filter((e) => e.kind === 'route-activation').length,
        requetesPendantRejeu:
          rapport.r5[`${parcours}-${source}`].requetesPendantRejeu,
        requetesAuMontage:
          rapport.r5[`${parcours}-${source}`].requetesAuMontage,
      };
      rapport.r5.requeteEtRoute[`${parcours}-${source}`] = releve;
      await exiger(
        releve.requetesTerminees >= 3 &&
          releve.routes >= 2 &&
          releve.requetesAuMontage === 1 &&
          releve.requetesPendantRejeu === 0,
        `R5 ${parcours} ${source} : ${releve.requetesTerminees} requêtes et ${releve.routes} activations de route après le premier geste ; au rejeu, ${releve.requetesAuMontage} appel au montage puis ${releve.requetesPendantRejeu}`,
      );
    }

  // R5, minifié : enregistré en rapide minifié, rejoué en complet non minifié.
  {
    const minifie = await construire('rapide-min', 'rapide', [], {
      minify: true,
    });
    const record = await enregistrer(minifie, 'stable');
    await garder('rapide-min-stable', record.json);
    const differences = differencesEntre(
      records.stable.complet.json,
      record.json,
    );
    const result = await rejouer(complet, record);
    rapport.r5.minifie = { ...result, differences: differences.length };
    await exiger(
      result.passe,
      `R5 minifié vers non minifié : ${result.jouees}/${result.etapes} étapes, ${result.domDifferents.length} DOM différents, ${result.alertes} alertes, ${result.restaurations} restaurations (${differences.length} différences d'enregistrement avec le complet)`,
      result,
    );
  }

  // R6 : témoins négatifs, chacun DOIT échouer.
  rapport.r6 = {};
  const temoin = async (option, parcours) => {
    const variante = await construire(option, 'rapide', [option]);
    const record = await enregistrer(variante, parcours);
    await garder(`${option}-${parcours}`, record.json);
    const reference = records[parcours].complet;
    const lectures = comparerLectures(reference, record);
    const differences = differencesEntre(reference.json, record.json);
    return {
      variante,
      record,
      releve: {
        lecturesAdressesDifferentes: lectures.adressesDifferentes.length,
        lecturesEtatsDifferentes: lectures.etatsDifferents.length,
        premiereAdresse: lectures.premiereAdresse,
        premierEtat: lectures.premierEtat,
        domDifferents: lectures.domDifferents,
        premierDom: lectures.premierDom,
        differences: differences.length,
        premiereDifference: differences[0],
      },
      lectures,
    };
  };
  {
    const { record, releve } = await temoin('decale-lignes', 'stable');
    const result = await rejouer(complet, record);
    rapport.r6.decaleLignes = { ...releve, rejeu: result };
    await exiger(
      releve.lecturesAdressesDifferentes + releve.lecturesEtatsDifferentes > 0,
      `R6 decale-lignes : R4a échoue (${releve.lecturesAdressesDifferentes} lectures aux adresses différentes, ${releve.lecturesEtatsDifferentes} aux états différents)`,
    );
    await exiger(
      releve.differences > 0,
      `R6 decale-lignes : R4b échoue (${releve.differences} différences)`,
    );
    await exiger(
      !result.passe && result.jouees < result.etapes,
      `R6 decale-lignes : rejeu arrêté (${result.jouees}/${result.etapes} étapes)`,
    );
  }
  {
    const stable = await temoin('sans-composant', 'stable');
    const stableRejeu = await rejouer(complet, stable.record);
    const entier = await enregistrer(stable.variante, 'entier');
    await garder('sans-composant-entier', entier.json);
    const result = await rejouer(complet, entier);
    rapport.r6.sansComposant = {
      ...stable.releve,
      rejeuStable: stableRejeu,
      rejeuEntier: result,
    };
    await exiger(
      stable.releve.lecturesEtatsDifferentes > 0,
      `R6 sans-composant : R4a échoue (${stable.releve.lecturesEtatsDifferentes} lectures aux états différents)`,
    );
    await exiger(
      stable.releve.differences > 0,
      `R6 sans-composant : R4b échoue (${stable.releve.differences} différences)`,
    );
    await exiger(
      result.domDifferents.length > 0,
      `R6 sans-composant : R5 échoue sur le parcours entier (${result.domDifferents.length} DOM différents : ${result.domDifferents.join(', ')} ; DOM final ${result.domFinalEgal ? 'égal' : 'différent'}). Sur le parcours stable il ${stableRejeu.passe ? 'PASSE' : 'échoue'}`,
    );
  }
  {
    const { releve } = await temoin('sans-resync', 'stable');
    rapport.r6.sansResync = releve;
    await exiger(
      releve.domDifferents[0] === REFUSES[0],
      `R6 sans-resync : R3 échoue au geste refusé (premier DOM différent : ${releve.domDifferents[0]})`,
    );
  }
  await ecrire();
  console.log('TOUS LES CONTRÔLES PASSENT');
} finally {
  await browser.close();
  await fermerServeurs();
}
