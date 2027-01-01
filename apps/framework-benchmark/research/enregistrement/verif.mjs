#!/usr/bin/env node
// Les contrôles de la sonde E0 : le mode rapide (S3 qui enregistre) donne-t-il
// les mêmes adresses que le moteur actuel, et sa session se rejoue-t-elle dans
// le moteur actuel ? Sort en code 1 au premier contrôle raté.
//   NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... node \
//     apps/framework-benchmark/research/enregistrement/verif.mjs
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { productionOnly, requireProduction } from '../../production-only.mjs';

requireProduction();
const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '../..');
const repo = resolve(app, '../..');
const configFile = join(app, 'vite.config.mjs');
const tmp = join(repo, 'tmp/enregistrement');
const sessions = join(tmp, 'sessions');
const mesures = join(here, 'mesures');
await mkdir(sessions, { recursive: true });
await mkdir(mesures, { recursive: true });

// -- Constructions -------------------------------------------------------------

const servers = [];
async function construire(label, mode, options = [], { minify = false } = {}) {
  const root = join(tmp, 'racines', label);
  execFileSync(
    process.execPath,
    [join(here, 'prepare.mjs'), root, mode, 'facade', ...options],
    { stdio: 'ignore' },
  );
  const lib = (path) => join(root, 'libs', path);
  const outDir = join(tmp, 'dist', label);
  await build({
    configFile,
    logLevel: 'error',
    plugins: [productionOnly()],
    resolve: {
      alias: {
        '@craft-ts/core/testing': lib('core/src/testing.ts'),
        '@craft-ts/core/devtools': lib('core/src/devtools.ts'),
        '@craft-ts/core/internal': lib('core/src/internal.ts'),
        '@craft-ts/core': lib('core/src/index.ts'),
        '@craft-ts/component': lib('component/src/index.ts'),
        '@craft-ts/style': lib('style/src/index.ts'),
      },
    },
    build: {
      outDir,
      emptyOutDir: true,
      minify: minify ? 'oxc' : false,
      rolldownOptions: {
        input: { page: join(app, 'craft-page/index.html') },
      },
    },
  });
  const server = await preview({
    configFile,
    logLevel: 'error',
    build: { outDir },
  });
  servers.push(server);
  return {
    label,
    mode,
    url: `http://127.0.0.1:${server.httpServer.address().port}/craft-page/`,
  };
}

// -- Scénario ------------------------------------------------------------------

const click = (selector) => (page) => page.click(selector);
const fill = (selector, value) => (page) => page.fill(selector, value);
const card = (scope, button) =>
  click(`${scope} >> .card__actions .btn >> nth=${button}`);
const column = (n, m) => `.board-column >> nth=${n} >> .card >> nth=${m}`;
const row = (n, button) =>
  click(`tbody tr >> nth=${n} >> .cell--actions button >> nth=${button}`);
const field = (n, tag) => `.form-field >> nth=${n} >> ${tag}`;
/** Le troisième élément vaut `true` quand la cible est `unstable` aujourd'hui. */
const GESTES = [
  ['chip pending', click('.chip >> nth=2')],
  ['chip all', click('.chip >> nth=0')],
  ['sort score', click('.sort-header >> nth=3 >> button')],
  ['sort score again', click('.sort-header >> nth=3 >> button')],
  ['sort joined', click('.sort-header >> nth=4 >> button')],
  ['star row 1', row(0, 1)],
  ['view row 3', row(2, 0)],
  ['flag row 2', row(1, 2)],
  ['view row 3 again', row(2, 0)],
  ['search type', fill('.search__input', 'ada')],
  ['search clear', click('.search .icon-btn')],
  ['menu open', click('.user-menu__toggle')],
  ['menu close', click('.user-menu__toggle')],
  ['density', click('.toolbar__group >> nth=1 >> .btn >> nth=1')],
  ['reset', click('.toolbar__group >> nth=1 >> .btn >> nth=0')],
  ['bell', click('.bell')],
  ['like card', card('.card >> nth=0', 0), true],
  ['pin card', card('.card >> nth=1', 1), true],
  ['unpin card', card('.card >> nth=1', 1), true],
  ['check task', click('.card >> nth=2 >> .task-toggle input'), true],
  ['like doing', card(column(1, 0), 0)],
  ['pin review', card(column(2, 1), 1)],
  ['check review', click(`${column(2, 2)} >> .task-toggle input`)],
  ['tab notes', click('.tab >> nth=2')],
  ['tab files', click('.tab >> nth=1')],
  ['download', click('.file-row >> nth=1 >> button'), true],
  ['tab board', click('.tab >> nth=0')],
  ['edit text', fill(field(1, 'input'), 'Hopper')],
  ['edit textarea', fill(field(4, 'textarea'), 'A few words')],
  ['edit select', (page) => page.selectOption(field(7, 'select'), 'Design')],
  ['checkbox', click('.control--check')],
  ['clear required', fill(field(0, 'input'), '')],
];
const ENTIER = GESTES;
const STABLE = GESTES.filter(([, , unstable]) => !unstable);
const BANC = [
  'toggle-one',
  'counter',
  'filter',
  'filter',
  'sort',
  'sort',
  'tab',
  'tab',
  'theme',
  'theme',
  'toggle-menu',
  'toggle-menu',
  'read-all',
  'density',
  'density',
  'noop',
  'remount',
];

// -- Page ----------------------------------------------------------------------

const browser = await chromium.launch();
async function ouvrir(build, sonde = '1', scale = 1) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`${build.url}?scale=${scale}&sonde=${sonde}`);
  try {
    await page.waitForFunction(
      () => Number.isFinite(window.__bench?.bootstrapMs) && window.__sonde,
    );
  } catch {
    throw new Error(`${build.label} : ${errors[0]}`);
  }
  const fermer = async () => {
    if (errors.length) throw new Error(`${build.label} : ${errors[0]}`);
    await context.close();
  };
  return { page, fermer };
}

/** Parcours A : après chaque étape, l'adresse de chaque élément et le DOM. */
async function parcoursA(build, scale) {
  const { page, fermer } = await ouvrir(build, '1', scale);
  const read = async (step) => ({
    step,
    ...(await page.evaluate(() => ({
      dom: window.__bench.snapshot(),
      adresses: window.__sonde.adresses(),
      reperes: window.__sonde.reperesMoteur(),
    }))),
  });
  const states = [await read('mount')];
  const steps = [
    ...BANC.map((action) => [
      `banc:${action}`,
      (p) => p.evaluate((name) => window.__bench.run(name), action),
    ]),
    ...ENTIER,
  ];
  for (const [name, act] of steps) {
    await act(page);
    await page.waitForTimeout(30);
    states.push(await read(name));
  }
  await fermer();
  return states;
}

function comparerA(reference, candidate) {
  const differences = [];
  let adresses = 0;
  let exemple;
  reference.forEach((state, index) => {
    const other = candidate[index];
    const length = Math.max(state.adresses.length, other.adresses.length);
    let count = 0;
    for (let k = 0; k < length; k++)
      if (state.adresses[k] !== other.adresses[k]) {
        count++;
        exemple ??= {
          etape: state.step,
          complet: state.adresses[k],
          autre: other.adresses[k],
        };
      }
    adresses += length;
    if (count || state.dom !== other.dom)
      differences.push({
        etape: state.step,
        adresses: count,
        domEgal: state.dom === other.dom,
      });
  });
  const statuses = (state) => {
    const counts = {};
    for (const line of state.adresses) {
      const key = line.split(' ').slice(2).join(' ');
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  };
  return {
    etats: reference.length,
    adressesComparees: adresses,
    etatsDifferents: differences.length,
    differences: differences.slice(0, 5),
    exemple,
    parEtape: reference.map((state) => ({
      etape: state.step,
      elements: state.adresses.length,
      ...statuses(state),
    })),
  };
}

/** Un enregistrement : gestes réels, et le DOM après chacun. */
async function enregistrer(build, gestes, sonde = '1') {
  const { page, fermer } = await ouvrir(build, sonde);
  const read = () =>
    page.evaluate(() => ({
      dom: window.__bench.snapshot(),
      sequence:
        JSON.parse(window.__sonde.session()).events.at(-1)?.sequence ?? 0,
    }));
  const initial = await read();
  const apres = [];
  for (const [name, act] of gestes) {
    await act(page);
    await page.waitForTimeout(30);
    apres.push({ name, ...(await read()) });
  }
  const json = await page.evaluate(() => window.__sonde.session());
  await fermer();
  return { initial, apres, json };
}

// -- Règle 1 : les deux enregistrements ----------------------------------------

/** `hover` et `scroll` : leur entrelacement dépend du navigateur. */
const MOBILES = new Set(['hover', 'scroll']);

/** `component:App#15 / state:x#1` sans ses numéros d'instance. */
const sansRangs = (address) =>
  address
    .split(' / ')
    .map((part) => part.replace(/#\d+$/, ''))
    .join(' / ');

/**
 * Horodatages et graine retirés ; identifiants remplacés par leur rang.
 * `instances` retire en plus le numéro d'instance des adresses de primitives
 * qui servent de clés d'état : sert à classer les différences, pas à les taire.
 */
function normaliser(json, { instances = false } = {}) {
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
  // Écartés des rangs et des clips : `performance`, et les mobiles, dont la
  // place entre les autres événements change d'un passage à l'autre.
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
        .map(([key, child]) => [
          instances && key.includes(' / ') ? sansRangs(key) : key,
          clean(child),
        ]),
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

function differencesEntre(complet, rapide, options) {
  const a = normaliser(complet, options);
  const b = normaliser(rapide, options);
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

function comparerSessions(complet, rapide) {
  const differences = differencesEntre(complet, rapide);
  // Ce qui reste une fois les numéros d'instance des clés d'état retirés.
  const horsRangs = differencesEntre(complet, rapide, { instances: true });
  const events = JSON.parse(rapide).events;
  const kinds = {};
  for (const e of events) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  const completEvents = JSON.parse(complet).events;
  const addresses = (list) => list.filter((e) => e.payload?.replayTarget);
  /** Les gestes et leurs adresses de rejeu, ce que la règle 1 nomme. */
  const gestures = (list) =>
    list
      .filter((e) => e.kind === 'dom' || e.kind === 'gesture')
      .map((e) => JSON.stringify([e.name, e.payload]));
  const x = gestures(completEvents);
  const y = gestures(events);
  return {
    evenements: { complet: completEvents.length, rapide: events.length },
    parSorteRapide: kinds,
    evenementsDom: {
      complet: completEvents.filter((e) => e.kind === 'dom').length,
      rapide: events.filter((e) => e.kind === 'dom').length,
    },
    adressesComparees: {
      complet: addresses(completEvents).length,
      rapide: addresses(events).length,
    },
    gestesDifferents: Array.from(
      { length: Math.max(x.length, y.length) },
      (_, i) => x[i] !== y[i],
    ).filter(Boolean).length,
    differences: differences.length,
    differencesHorsRangsInstance: horsRangs.length,
    listeDifferences: differences.slice(0, 40),
  };
}

// -- Règle 2 : le rejeu par le moteur actuel -----------------------------------

/** Seule normalisation : le contrôleur écrit lui-même `value="on"`. */
const lisser = (dom) =>
  dom
    .split('\n')
    .map((line) =>
      line.startsWith('<input') && line.includes('type="checkbox"')
        ? line.replace(' value="on"', '')
        : line,
    )
    .join('\n');

async function rejouer(complet, json, enregistrement) {
  const { page, fermer } = await ouvrir(complet);
  const replay = await page.evaluate((s) => window.__sonde.rejouer(s), json);
  await fermer();
  const sequences = new Map(
    JSON.parse(json).events.map((e) => [e.id, e.sequence]),
  );
  const domDifferents = [];
  const sansPas = [];
  if (lisser(replay.initial) !== lisser(enregistrement.initial.dom))
    domDifferents.push('mount');
  let previous = enregistrement.initial.sequence;
  for (const geste of enregistrement.apres) {
    const own = replay.etapes.filter((step) => {
      const sequence = sequences.get(step.id);
      return sequence > previous && sequence <= geste.sequence;
    });
    if (!own.length) sansPas.push(geste.name);
    const last = replay.etapes
      .filter((step) => sequences.get(step.id) <= geste.sequence)
      .at(-1);
    if (lisser(last?.dom ?? replay.initial) !== lisser(geste.dom))
      domDifferents.push(geste.name);
    previous = geste.sequence;
  }
  const cibles = {
    resolved: 0,
    missing: 0,
    ambiguous: 0,
    'unstable-identity': 0,
    'foreign-runtime': 0,
    autreQueSelecteur: 0,
  };
  for (const { cible } of replay.etapes) {
    if (!cible) continue;
    cibles[cible.status]++;
    if (cible.status === 'resolved' && !cible.memeQueSelecteur)
      cibles.autreQueSelecteur++;
  }
  const of = (type) => replay.journal.filter((entry) => entry.type === type);
  const result = {
    gestes: enregistrement.apres.length,
    etapes: replay.total,
    jouees: replay.jouees,
    domDifferents,
    gestesSansPas: sansPas,
    ecarts: replay.etapes.filter((step) => step.ecart).length,
    erreurs: of('erreur').length,
    alertes: of('alerte').length,
    restaurations: of('restauration').length,
    cibles,
    journal: replay.journal.slice(0, 8),
    premierEcart: JSON.stringify(
      replay.etapes.find((step) => step.ecart)?.ecart,
    )?.slice(0, 600),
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

// -- Contrôles -----------------------------------------------------------------

const rapport = {
  gestes: { entier: ENTIER.length, stable: STABLE.length },
};
const ecrire = () =>
  writeFile(
    join(mesures, 'verif.json'),
    JSON.stringify(rapport, null, 2) + '\n',
  );
async function exiger(condition, message) {
  console.log(`${condition ? 'ok   ' : 'ÉCHEC'} ${message}`);
  if (condition) return;
  rapport.echec = message;
  await ecrire();
  throw new Error(message);
}
const garder = async (name, json) => {
  await writeFile(join(sessions, `${name}.json`), json);
};

try {
  const complet = await construire('complet', 'complet');
  const rapide = await construire('rapide', 'rapide');

  // C0 : adresses et DOM, parcours A, échelles 1 et 2.
  rapport.c0 = {};
  const references = {};
  for (const scale of [1, 2]) {
    const a = (references[scale] = await parcoursA(complet, scale));
    const b = await parcoursA(rapide, scale);
    const result = comparerA(a, b);
    result.reperesMoteur = {
      complet: a[0].reperes,
      rapide: Math.max(...b.map((state) => state.reperes)),
    };
    rapport.c0[`echelle${scale}`] = result;
    await exiger(
      result.reperesMoteur.complet > 0 && result.reperesMoteur.rapide === 0,
      `C0 échelle ${scale} : le mode rapide ne monte rien par l'interpréteur (repères ${result.reperesMoteur.complet} / ${result.reperesMoteur.rapide})`,
    );
    await exiger(
      result.etatsDifferents === 0,
      `C0 échelle ${scale} : ${result.etats} états, ${result.adressesComparees} adresses, ${result.etatsDifferents} états différents`,
    );
  }

  // C1 : mêmes enregistrements, B entier et B stable, sans et avec corrélation.
  rapport.c1 = {};
  const records = {};
  for (const [parcours, gestes] of [
    ['entier', ENTIER],
    ['stable', STABLE],
  ])
    for (const sonde of ['1', 'corr']) {
      const key = `${parcours}${sonde === 'corr' ? '-corr' : ''}`;
      const a = await enregistrer(complet, gestes, sonde);
      const b = await enregistrer(rapide, gestes, sonde);
      records[key] = { complet: a, rapide: b };
      await garder(`complet-${key}`, a.json);
      await garder(`rapide-${key}`, b.json);
      const result = comparerSessions(a.json, b.json);
      result.gestes = gestes.length;
      result.domDifferents = a.apres.filter(
        (g, i) => g.dom !== b.apres[i].dom,
      ).length;
      rapport.c1[key] = result;
      // Règle 1 : mêmes gestes, mêmes adresses. Les seules différences
      // admises ailleurs sont des numéros d'instance ; elles sont listées.
      await exiger(
        result.gestesDifferents === 0 &&
          result.differencesHorsRangsInstance === 0 &&
          result.domDifferents === 0,
        `C1 ${key} : ${gestes.length} gestes, ${result.evenementsDom.rapide} événements dom, ${result.adressesComparees.rapide} adresses, ${result.gestesDifferents} gestes différents, ${result.differences} différences, ${result.differencesHorsRangsInstance} hors numéros d’instance`,
      );
    }

  // C2 : rejeu de B stable par le moteur actuel.
  rapport.c2 = {};
  for (const source of ['complet', 'rapide']) {
    const record = records.stable[source];
    const result = await rejouer(complet, record.json, record);
    rapport.c2[source] = result;
    await exiger(
      result.passe,
      `C2 session ${source} : ${result.jouees}/${result.etapes} étapes, ${result.domDifferents.length} DOM différents, cibles ${result.cibles.resolved} résolues ${result.cibles.missing} introuvables ${result.cibles.ambiguous} ambiguës, ${result.alertes} alertes, ${result.restaurations} restaurations`,
    );
  }
  for (const source of ['complet', 'rapide']) {
    const { json } = records.stable[source];
    const size = Buffer.byteLength(json);
    rapport.c2[source].octetsSession = size;
    if (size < 1024 * 1024)
      await writeFile(join(sessions, `session-stable-${source}.json`), json);
  }

  // C3 : B entier, relevé ; le même pour les deux sessions.
  rapport.c3 = {};
  for (const source of ['complet', 'rapide']) {
    const record = records.entier[source];
    rapport.c3[source] = await rejouer(complet, record.json, record);
  }
  const summary = (r) =>
    JSON.stringify([
      r.etapes,
      r.jouees,
      r.cibles,
      r.alertes,
      r.restaurations,
      r.ecarts,
      r.erreurs,
      r.domDifferents,
    ]);
  const c3 = rapport.c3.rapide;
  await exiger(
    summary(rapport.c3.complet) === summary(c3),
    `C3 même relevé pour les deux sessions : ${c3.jouees}/${c3.etapes}, ${c3.cibles['unstable-identity']} cibles instables, ${c3.alertes} alertes, ${c3.restaurations} restaurations, ${c3.domDifferents.length} DOM différents`,
  );

  // C4 : témoins négatifs, chacun DOIT échouer.
  rapport.c4 = {};
  const decale = await construire('decale', 'rapide', ['decale-lignes']);
  {
    const addresses = comparerA(references[1], await parcoursA(decale, 1));
    const record = await enregistrer(decale, STABLE);
    const sessionsDiff = comparerSessions(
      records.stable.complet.json,
      record.json,
    );
    const replay = await rejouer(complet, record.json, record);
    rapport.c4.decale = { c0: addresses, c1: sessionsDiff, c2: replay };
    delete addresses.parEtape;
    await exiger(
      addresses.etatsDifferents > 0,
      `C4a moteur décalé : C0 échoue (${addresses.etatsDifferents}/${addresses.etats} états)`,
    );
    await exiger(
      sessionsDiff.gestesDifferents > 0,
      `C4a moteur décalé : C1 échoue (${sessionsDiff.gestesDifferents} gestes différents, ${sessionsDiff.differencesHorsRangsInstance} différences hors rangs)`,
    );
    await exiger(
      !replay.passe && (replay.ecarts > 0 || replay.domDifferents.length > 0),
      `C4a moteur décalé : le rejeu échoue (${replay.jouees}/${replay.etapes}, ${replay.ecarts} écarts, ${replay.domDifferents.length} DOM différents)`,
    );
  }
  const record = records.stable.rapide;
  /** Change l'adresse du clic enregistré pour le geste « star row 1 ». */
  const falsifier = (componentPathOf) => {
    const session = JSON.parse(record.json);
    const clickOf = (name) => {
      const i = record.apres.findIndex((g) => g.name === name);
      return session.events.find(
        (e) =>
          e.kind === 'dom' &&
          e.sequence > record.apres[i - 1].sequence &&
          e.sequence <= record.apres[i].sequence,
      );
    };
    const target = clickOf('star row 1').payload.replayTarget;
    const path = componentPathOf(clickOf);
    if (path[0] === target.componentPath[0]) throw new Error('témoin nul');
    target.componentPath = path;
    return JSON.stringify(session);
  };
  {
    const json = falsifier(
      (clickOf) => clickOf('flag row 2').payload.replayTarget.componentPath,
    );
    const replay = await rejouer(complet, json, record);
    rapport.c4.voisin = replay;
    await exiger(
      !replay.passe &&
        (replay.jouees < replay.etapes || replay.domDifferents.length > 0),
      `C4b adresse du voisin : ${replay.jouees}/${replay.etapes}, ${replay.domDifferents.length} DOM différents, ${replay.ecarts} écarts`,
    );
  }
  {
    const json = falsifier(() => ['0123456789abcdef']);
    const replay = await rejouer(complet, json, record);
    rapport.c4.inconnue = replay;
    await exiger(
      !replay.passe &&
        replay.alertes > 0 &&
        replay.cibles.missing === 1 &&
        replay.jouees === replay.etapes &&
        !replay.domDifferents.length &&
        !replay.ecarts &&
        !replay.restaurations,
      `C4c adresse inconnue : DOM juste (repli par sélecteur), vue seulement par ${replay.alertes} alerte et ${replay.cibles.missing} cible introuvable`,
    );
  }
  {
    const stables = await construire('stables', 'rapide', ['lignes-stables']);
    const result = comparerA(references[1], await parcoursA(stables, 1));
    delete result.parEtape;
    rapport.c4.toutesStables = result;
    await exiger(
      result.etatsDifferents > 0,
      `C4d toutes les lignes stables : C0 échoue (${result.etatsDifferents}/${result.etats} états)`,
    );
  }

  // C5 : enregistrer en rapide minifié, rejouer en complet non minifié.
  const minifie = await construire('rapide-min', 'rapide', [], {
    minify: true,
  });
  const production = await enregistrer(minifie, STABLE);
  await garder('rapide-min-stable', production.json);
  rapport.c5 = {
    c1: comparerSessions(records.stable.complet.json, production.json),
    c2: await rejouer(complet, production.json, production),
  };
  await exiger(
    rapport.c5.c2.passe &&
      rapport.c5.c1.gestesDifferents === 0 &&
      rapport.c5.c1.differencesHorsRangsInstance === 0,
    `C5 minifié vers non minifié : ${rapport.c5.c2.jouees}/${rapport.c5.c2.etapes}, ${rapport.c5.c2.domDifferents.length} DOM différents, ${rapport.c5.c2.alertes} alertes, ${rapport.c5.c1.gestesDifferents} gestes différents, ${rapport.c5.c1.differencesHorsRangsInstance} différences hors rangs`,
  );
  await ecrire();
  console.log('TOUS LES CONTRÔLES PASSENT');
} finally {
  await browser.close();
  for (const server of servers)
    await new Promise((done) => server.httpServer.close(done));
}
