#!/usr/bin/env node
// Sonde C0 : la décomposition du temps du moteur, par postes (règle 4).
//   VARIANTES=main,borne N=200 REP=10 NODE_ENV=production \
//     PLAYWRIGHT_BROWSERS_PATH=... \
//     node apps/framework-benchmark/research/coeur/profil.mjs
// Construction non minifiée avec table des sources, profil CPU par CDP à
// 100 µs, une session par phase. TOUS LES TEMPS SONT INDICATIFS : ils donnent
// des parts, pas des mesures. Écrit `mesures/profil-n<N>.json` (ou `OUTPUT`).
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping';

process.env.ESPACE ||= 'profil';
const commun = await import('./commun.mjs');
const { greffonDe } = await import('./retraits.mjs');
const { sourceDe } = await import('./variantes-page.mjs');

const VARIANTES = (process.env.VARIANTES ?? 'main,borne').split(',');
const N = Number(process.env.N ?? 200);
const REP = Number(process.env.REP ?? 10);
const sortie = resolve(
  commun.repo,
  process.env.OUTPUT ?? join(commun.here, 'mesures', `profil-n${N}.json`),
);
const PHASES = ['demarrage', 'aller', 'retour'];

// --- Le rangement ----------------------------------------------------------

/** Les « outils » : reconnus au nom, où qu'ils soient dans la pile. */
const OUTILS = [
  [
    'registre et adresses',
    'registre',
    ['ɵregisterCraftPrimitive', 'ɵregisterCraftReplayMethod'],
  ],
  [
    'liens et crochets du rejeu',
    'liens',
    ['ɵlinkCraftReplayTarget', 'ɵunlinkCraftReplayTarget'],
  ],
  [
    'liens et crochets du rejeu',
    'instantanés',
    [
      'registerSnapshotReader',
      'ɵtrackActiveEffect',
      'ɵuntrackActiveEffect',
      'ɵinjectAppSnapshotRegistry',
      'ɵinjectAppSnapshotRegistryIn',
      'InsertionSnapshotRegistry',
      'provideInsertionSnapshotRegistry',
    ],
  ],
  [
    'liens et crochets du rejeu',
    'étiquettes',
    [
      'ɵmergeHostTags',
      'ɵprovideHostName',
      'ɵprepareOwnerTags',
      'registerRuntimeTargets',
      'ɵregisterCraftTarget',
    ],
  ],
  [
    'liens et crochets du rejeu',
    'identité',
    ['ɵchildCraftRenderIdentity', 'childCraftRenderIdentity'],
  ],
  [
    'liens et crochets du rejeu',
    'enveloppes',
    ['injectFnWrapper', 'ɵinjectReactiveReadObservers'],
  ],
  [
    'liens et crochets du rejeu',
    'noms',
    ['setCraftLocatorContentNames', 'directCraftContentNames'],
  ],
  [
    'liens et crochets du rejeu',
    'contexte',
    [
      'ɵprovideStateMethodRuntimeContext',
      'ɵprovidePrimitiveMethodRuntimeContext',
    ],
  ],
  [
    'injection et services',
    undefined,
    ['ɵcreateHostTaggedInjector', 'ɵcreateInsertionInjector'],
  ],
];
const OUTIL = new Map(
  OUTILS.flatMap(([poste, detail, noms]) =>
    noms.map((nom) => [nom, { poste, detail }]),
  ),
);

/** Sinon, le fichier de la première fonction du moteur. L'ordre compte. */
const FICHIERS = [
  ['page', /(^|\/)main\.ts$/],
  ['rendu', /(^|\/)component\/src\/|craft-dom/],
  [
    'injection et services',
    /craft-injector|craft-compat|lifecycle|craft-service|craft-app/,
  ],
  ['pilote des générateurs', /craft-generator|fn-wrapper/],
  [
    'signaux et effets',
    /craft-signal|alien-signals|craft-effect|craft-computed-release|linked-signal|temporal/,
  ],
  [
    'création des états',
    /\/state\.ts|craft-primitive-gen|reactive-read|yieldable|craft-method\.ts|insert|craft-computed|take-app|runtime-context|stream-kernel/,
  ],
  ['registre et adresses', /craft-primitive-registry|method-replay|loop-guard/],
  ['liens et crochets du rejeu', /replay|render-identity|trace|correlation/],
  [
    'routeur, requête, chargement',
    /rout|query|http|loader|navigation|transition|async-process|resource|url|source\$|source\.ts|craft-await|exception|schema|security|pipe|style\/src/,
  ],
];

const POSTES = [
  'registre et adresses',
  'injection et services',
  'création des états',
  'pilote des générateurs',
  'signaux et effets',
  'rendu',
  'liens et crochets du rejeu',
  'ramasse-miettes',
  'mise en page et script de mesure',
  'page',
  'routeur, requête, chargement',
  'analyse du script et natif sans pile',
  'divers',
];

/** `pile` : de la fonction échantillonnée vers la racine. */
function poste(pile) {
  const feuille = pile[0];
  if (feuille.nom === '(garbage collector)')
    return { poste: 'ramasse-miettes' };
  // La mise en page forcée (`offsetHeight`) : un natif appelé par le script de
  // mesure. Avant les autres règles.
  const premierJs = pile.find((f) => f.genre !== 'natif');
  if (premierJs?.genre === 'mesure')
    return { poste: 'mise en page et script de mesure' };
  for (const f of pile) {
    const outil = f.genre === 'moteur' && OUTIL.get(f.nom);
    if (outil) return outil;
  }
  // Le temps natif du DOM (insertBefore, setAttribute...) va à son appelant.
  // Le code généré sans correspondance (enveloppe de module) est sauté.
  const appelant = pile.find(
    (f) => f.genre === 'moteur' && f.source !== '(sans source)',
  );
  if (!appelant) return { poste: 'analyse du script et natif sans pile' };
  const nom =
    FICHIERS.find(([, motif]) => motif.test(appelant.source))?.[0] ?? 'divers';
  return {
    poste: nom,
    detail:
      nom === 'rendu' && feuille.genre === 'natif'
        ? 'dont DOM natif'
        : undefined,
  };
}

// --- Le profil -------------------------------------------------------------

async function traducteur(label) {
  const dossier = join(commun.tmp, 'dist', process.env.ESPACE, label);
  const fichiers = await readdir(dossier, { recursive: true });
  const cartes = new Map();
  for (const f of fichiers.filter((x) => x.endsWith('.js.map')))
    cartes.set(
      `/${f.slice(0, -4)}`,
      new TraceMap(await readFile(join(dossier, f), 'utf8')),
    );
  const memo = new Map();
  return (frame) => {
    const cle = `${frame.url}:${frame.lineNumber}:${frame.columnNumber}:${frame.functionName}`;
    let lu = memo.get(cle);
    if (lu) return lu;
    const nom = frame.functionName.replace(/\$\d+$/, '') || '(anonyme)';
    const carte = frame.url && cartes.get(new URL(frame.url).pathname);
    if (carte) {
      const p = originalPositionFor(carte, {
        line: frame.lineNumber + 1,
        column: frame.columnNumber,
      });
      const source = p.source?.split('/libs/').pop() ?? '(sans source)';
      lu = { nom, source, genre: 'moteur' };
    } else
      // Un script injecté (préparation, evaluate) n'a pas d'URL mais a des
      // lignes ; une fonction native n'en a pas.
      lu = {
        nom,
        source: '',
        genre: frame.lineNumber >= 0 ? 'mesure' : 'natif',
      };
    memo.set(cle, lu);
    return lu;
  };
}

/** Ajoute les échantillons d'un profil au relevé d'un chargement. */
function ranger(profile, traduire, releve) {
  const noeuds = new Map(profile.nodes.map((n) => [n.id, n]));
  const parents = new Map();
  for (const n of profile.nodes)
    for (const enfant of n.children ?? []) parents.set(enfant, n.id);
  const memo = new Map();
  profile.samples.forEach((id, i) => {
    let lu = memo.get(id);
    if (lu === undefined) {
      const pile = [];
      for (let j = id; j; j = parents.get(j)) {
        const frame = noeuds.get(j).callFrame;
        if (frame.functionName !== '(root)') pile.push(traduire(frame));
      }
      const feuille = pile[0];
      if (!feuille || feuille.nom === '(idle)') lu = null;
      else {
        const place =
          feuille.nom === '(program)'
            ? { poste: 'analyse du script et natif sans pile' }
            : poste(pile);
        lu = {
          ...place,
          fonction: `${feuille.nom}  ${feuille.source}`.trim(),
        };
      }
      memo.set(id, lu);
    }
    if (!lu) return;
    const ms = Math.max(0, profile.timeDeltas[i] ?? 0) / 1000;
    const ajouter = (table, cle) => (table[cle] = (table[cle] ?? 0) + ms);
    releve.total += ms;
    ajouter(releve.postes, lu.poste);
    if (lu.detail) ajouter(releve.details, `${lu.poste} : ${lu.detail}`);
    ajouter(releve.fonctions, `${lu.fonction} @ ${lu.poste}`);
  });
}

async function profiler(browser, variante, traduire) {
  const { contexte, page, erreurs } = await commun.nouvellePage(browser, N);
  try {
    const cdp = await contexte.newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    const releves = {};
    const phase = async (nom, geste) => {
      await cdp.send('Profiler.start');
      await geste();
      const { profile } = await cdp.send('Profiler.stop');
      releves[nom] = { total: 0, postes: {}, details: {}, fonctions: {} };
      ranger(profile, traduire, releves[nom]);
      await page.waitForTimeout(100);
    };
    const cliquer = (rang, pret, attendu) =>
      page.evaluate(
        ({ rang, pret, attendu }) =>
          window.__quand(
            () =>
              pret === 'articles'
                ? document.querySelectorAll('.brouillon li').length === attendu
                : !document.querySelector('.brouillon') &&
                  document.getElementsByClassName('ligne').length === attendu,
            () =>
              document.querySelector(`nav button:nth-child(${rang})`).click(),
          ),
        { rang, pret, attendu },
      );
    await phase('demarrage', async () => {
      await page.goto(commun.adresse(variante, N));
      await page.evaluate(() => window.__liste);
    });
    await phase('aller', () => cliquer(2, 'articles', N || 3));
    await phase('retour', () => cliquer(1, 'lignes', N || 4));
    commun.exigerSansErreur(variante, erreurs);
    return releves;
  } finally {
    await contexte.close();
  }
}

const avecCarte = {
  name: 'table-des-sources',
  config: () => ({ build: { sourcemap: true } }),
};

function construire(nom) {
  const page = nom.startsWith('page-') ? sourceDe(nom) : undefined;
  const retrait =
    page || nom === 'main' || nom === 'temoin' ? [] : [greffonDe(nom)];
  return commun.construireCraft(nom, {
    page,
    minify: false,
    plugins: [...retrait, avecCarte],
  });
}

const arrondi = (x) => Math.round(x * 100) / 100;
const moyenne = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Moyenne et médiane des REP chargements d'une phase. */
function resumer(releves) {
  const total = moyenne(releves.map((r) => r.total));
  const table = (cle, noms) =>
    Object.fromEntries(
      noms.map((nom) => {
        const xs = releves.map((r) => r[cle][nom] ?? 0);
        return [
          nom,
          {
            moyenne: arrondi(moyenne(xs)),
            mediane: arrondi(commun.mediane(xs)),
            part: arrondi((100 * moyenne(xs)) / total),
          },
        ];
      }),
    );
  const union = (cle) => [
    ...new Set(releves.flatMap((r) => Object.keys(r[cle]))),
  ];
  const fonctions = union('fonctions')
    .map((nom) => [nom, moyenne(releves.map((r) => r.fonctions[nom] ?? 0))])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([nom, ms]) => {
      const [fonction, sonPoste] = nom.split(' @ ');
      return { fonction, poste: sonPoste, ms: arrondi(ms) };
    });
  return {
    total: {
      moyenne: arrondi(total),
      mediane: arrondi(commun.mediane(releves.map((r) => r.total))),
    },
    postes: table('postes', POSTES),
    details: table('details', union('details').sort()),
    fonctions,
  };
}

const chargeAuDebut = loadavg();
const browser = await chromium.launch();
try {
  const prets = [];
  for (const nom of VARIANTES) {
    const variante = await construire(nom);
    prets.push({ variante, traduire: await traducteur(nom), releves: [] });
  }
  for (let rep = 0; rep < REP; rep++)
    for (const v of rep % 2 ? [...prets].reverse() : prets)
      v.releves.push(await profiler(browser, v.variante, v.traduire));

  const resultats = {};
  for (const { variante, releves } of prets)
    resultats[variante.label] = Object.fromEntries(
      PHASES.map((p) => [p, resumer(releves.map((r) => r[p]))]),
    );

  const controles = [];
  for (const phase of PHASES) {
    console.log(`\n${phase} (indicatif, moyenne de ${REP}, ms et part)`);
    console.log(''.padEnd(40) + VARIANTES.map((v) => v.padStart(20)).join(''));
    const cellule = (x) =>
      x
        ? `${x.moyenne.toFixed(1)} ${x.part.toFixed(0).padStart(3)} %`.padStart(
            20,
          )
        : '-'.padStart(20);
    const details = [
      ...new Set(
        VARIANTES.flatMap((v) => Object.keys(resultats[v][phase].details)),
      ),
    ].sort();
    for (const nom of POSTES) {
      console.log(
        nom.padEnd(40) +
          VARIANTES.map((v) => cellule(resultats[v][phase].postes[nom])).join(
            '',
          ),
      );
      for (const d of details.filter((x) => x.startsWith(`${nom} : `)))
        console.log(
          `    ${d.slice(nom.length + 3)}`.padEnd(40) +
            VARIANTES.map((v) => cellule(resultats[v][phase].details[d])).join(
              '',
            ),
        );
    }
    console.log(
      'total'.padEnd(40) +
        VARIANTES.map((v) =>
          resultats[v][phase].total.moyenne.toFixed(1).padStart(14),
        )
          .map((x) => x.padEnd(20))
          .join(''),
    );
    for (const v of VARIANTES) {
      const r = resultats[v][phase];
      const somme = Object.values(r.postes).reduce((a, p) => a + p.moyenne, 0);
      controles.push({
        variante: v,
        phase,
        sommeDesPostes: arrondi(somme),
        total: r.total.moyenne,
        partDivers: r.postes.divers.part,
        ok: Math.abs(somme - r.total.moyenne) < 0.2 && r.postes.divers.part < 5,
      });
    }
  }
  await mkdir(dirname(sortie), { recursive: true });
  await writeFile(
    sortie,
    JSON.stringify(
      {
        avertissement: 'Temps indicatifs.',
        n: N,
        repetitions: REP,
        intervalleMicrosecondes: 100,
        navigateur: browser.version(),
        chargeMachine: { debut: chargeAuDebut, fin: loadavg() },
        controles,
        resultats,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`\nÉcrit : ${sortie}`);
  const rates = controles.filter((c) => !c.ok);
  if (rates.length) {
    console.error(`Contrôle raté : ${JSON.stringify(rates)}`);
    process.exitCode = 1;
  } else
    console.log('Contrôle : somme des postes = total, « divers » sous 5 %.');
} finally {
  await browser.close();
  await commun.fermer();
}
