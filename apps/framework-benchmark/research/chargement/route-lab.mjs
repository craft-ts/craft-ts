// Banc de chargement à froid des routes réelles de la démo (étape C0). Voir README.md.
//   node route-lab.mjs --variantes ref=<dossier>,aa=<dossier>[,c1=<dossier>…]
//     [--routes /counter,/herbier] [--passes 9] [--chargements 15] [--ralenti 1]
//     [--postes] [--essai] [--dom-different <nom>[,<nom>]] [--sortie <fichier.json>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { loadavg } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { median } from '../../lab-stats.mjs';

const ROUTES = {
  '/counter': {
    selecteur: '[data-testid=counter-page]',
    titre: '[data-testid=counter-page] h1',
    texte: 'Counter',
    // Chaîne propre au fichier de la route, pour le reconnaître parmi les JS chargés.
    marque: 'counter-page',
  },
  '/herbier': {
    selecteur: 'main h1',
    titre: 'main h1',
    texte: 'Herbier design system',
    marque: 'Herbier design system',
  },
};
const SEUIL = 0.03;
const REPOS_MS = 400;
const GARDE_MS = 15_000;
const MIME = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const METRIQUES = [
  'ThreadTime',
  'TaskDuration',
  'ScriptDuration',
  'LayoutDuration',
  'RecalcStyleDuration',
];
// Colonnes d'un relevé. `thread` décide ; les autres contrôlent ou informent.
const COLONNES = [
  'thread',
  'processus',
  'repos',
  'processusRepos',
  'script',
  'layout',
  'style',
  'tache',
  'horloge',
];

const { values: opt } = parseArgs({
  options: {
    variantes: { type: 'string' },
    routes: { type: 'string', default: '/counter,/herbier' },
    passes: { type: 'string', default: '9' },
    chargements: { type: 'string', default: '15' },
    ralenti: { type: 'string', default: '1' },
    postes: { type: 'boolean', default: false },
    essai: { type: 'boolean', default: false },
    'dom-different': { type: 'string', default: '' },
    sortie: { type: 'string', default: 'tmp/chargement/rapport.json' },
  },
});

class Arret extends Error {}
const exiger = (condition, message) => {
  if (!condition) throw new Arret(message);
};

const passes = Number(opt.passes);
const chargements = Number(opt.chargements);
const ralenti = Number(opt.ralenti);
const routes = opt.routes.split(',');
const domDifferent = opt['dom-different'].split(',').filter(Boolean);
const variantes = (opt.variantes ?? '')
  .split(',')
  .filter(Boolean)
  .map((v) => {
    const i = v.indexOf('=');
    return { nom: v.slice(0, i), dossier: resolve(v.slice(i + 1)) };
  });
exiger(
  variantes.length && variantes.every((v) => v.nom),
  '--variantes nom=dossier[,nom=dossier] est obligatoire',
);
exiger(
  variantes.some((v) => v.nom === 'aa'),
  'la variante témoin `aa` est obligatoire',
);
exiger(variantes[0].nom !== 'aa', '`aa` ne peut pas être la référence');
exiger(
  routes.every((r) => ROUTES[r]),
  `route inconnue : ${opt.routes}`,
);
exiger(
  opt.essai || (passes >= 9 && chargements >= 3),
  '--passes >= 9 et --chargements >= 3, sauf avec --essai',
);

// ---------------------------------------------------------------- fichiers, serveurs

function lire(dossier) {
  const fichiers = new Map();
  const parcourir = (d) => {
    for (const nom of readdirSync(d)) {
      const f = join(d, nom);
      if (statSync(f).isDirectory()) parcourir(f);
      else
        fichiers.set(
          '/' + relative(dossier, f).split(sep).join('/'),
          readFileSync(f),
        );
    }
  };
  parcourir(dossier);
  exiger(fichiers.has('/index.html'), `pas d'index.html dans ${dossier}`);
  return fichiers;
}

const empreinte = (fichiers) => {
  const h = createHash('sha256');
  for (const nom of [...fichiers.keys()].sort())
    h.update(`${nom}\0${fichiers.get(nom).length}\0`).update(fichiers.get(nom));
  return h.digest('hex');
};

/** Sert un dossier en mémoire. `pages` remplace le document d'une route, `remplacements` un fichier. */
async function servir(
  fichiers,
  { pages = {}, remplacements = new Map() } = {},
) {
  const manquants = [];
  const servi = {};
  const serveur = createServer((requete, reponse) => {
    const chemin = decodeURIComponent(
      new URL(requete.url, 'http://x').pathname,
    );
    reponse.setHeader('cache-control', 'no-store');
    let type = MIME[extname(chemin)] ?? 'application/octet-stream';
    let corps = remplacements.get(chemin) ?? fichiers.get(chemin);
    if (corps === undefined && !chemin.startsWith('/assets/')) {
      const propre = `${chemin.replace(/\/$/, '')}/index.html`;
      const nom = fichiers.has(propre) ? propre : '/index.html';
      corps = pages[chemin] ?? fichiers.get(nom);
      servi[chemin] = pages[chemin] ? 'page fabriquée' : nom;
      type = MIME['.html'];
    }
    if (corps === undefined) {
      manquants.push(chemin);
      reponse.statusCode = 404;
      return reponse.end();
    }
    reponse.setHeader('content-type', type);
    reponse.end(corps);
  });
  await new Promise((d) => serveur.listen(0, '127.0.0.1', d));
  return {
    url: `http://127.0.0.1:${serveur.address().port}`,
    manquants,
    servi,
    fermer: () => {
      serveur.closeAllConnections();
      serveur.close();
    },
  };
}

// ---------------------------------------------------------------- un chargement

const lancer = () =>
  chromium.launch({
    args: [
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
      '--js-flags=--single-threaded',
    ],
  });

// Exécuté dans la page avant tout script : signale la fin une seule fois.
function guetteur(selecteur) {
  if (location.protocol !== 'http:') return;
  let arme = true;
  const voir = () => {
    if (
      !arme ||
      document.readyState !== 'complete' ||
      !document.querySelector(selecteur)
    )
      return;
    arme = false;
    observateur.disconnect();
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        window.__fin(
          JSON.stringify({
            t: performance.now(),
            js: performance
              .getEntriesByType('resource')
              .filter((e) => e.name.endsWith('.js')).length,
          }),
        ),
      ),
    );
  };
  const observateur = new MutationObserver(voir);
  observateur.observe(document, { childList: true, subtree: true });
  addEventListener('load', voir);
}

const cpuProcessus = (pid) => {
  let ns = 0;
  for (const tid of readdirSync(`/proc/${pid}/task`)) {
    try {
      ns += Number(
        readFileSync(`/proc/${pid}/task/${tid}/schedstat`, 'utf8').split(
          ' ',
        )[0],
      );
    } catch {
      // fil mort entre la liste et la lecture : non compté
    }
  }
  return ns / 1e6;
};

async function rendu(sessionNavigateur) {
  for (let essai = 0; ; essai++) {
    const { processInfo } = await sessionNavigateur.send(
      'SystemInfo.getProcessInfo',
    );
    const l = processInfo.filter((p) => p.type === 'renderer');
    if (l.length === 1) return l[0].id;
    exiger(essai < 200, `${l.length} processus de rendu au lieu d'un`);
    await new Promise((d) => setTimeout(d, 10));
  }
}

async function releve(cdp, pid) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const processus = cpuProcessus(pid);
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  for (const nom of METRIQUES)
    exiger(m[nom] !== undefined, `métrique absente : ${nom}`);
  return { m, processus };
}

const nombreElements = () =>
  document.querySelectorAll('*:not(script):not(link)').length;

const etatPage = ([selecteur, titre]) => {
  const corps = document.body.cloneNode(true);
  corps.querySelectorAll('script, link').forEach((n) => n.remove());
  return {
    present: !!document.querySelector(selecteur),
    titre: document.querySelector(titre)?.textContent.trim(),
    elements: document.querySelectorAll('*:not(script):not(link)').length,
    corps: corps.innerHTML,
    hauteur: document.querySelector('main')?.scrollHeight,
    js: performance
      .getEntriesByType('resource')
      .map((e) => new URL(e.name).pathname)
      .filter((p) => p.endsWith('.js'))
      .sort(),
  };
};

/**
 * Charge `route` dans un contexte neuf. Avec `controle`, relève aussi le DOM ;
 * les valeurs de ce chargement ne sont alors pas comptées.
 */
async function charger(browser, sessionNavigateur, serveur, route, controle) {
  const r = ROUTES[route];
  const ou = `${serveur.url}${route}`;
  serveur.manquants.length = 0;
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  let garde;
  try {
    const page = await context.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.addInitScript(guetteur, r.selecteur);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Runtime.addBinding', { name: '__fin' });
    if (ralenti > 1)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: ralenti });
    const fin = new Promise((ok, ko) => {
      cdp.on('Runtime.bindingCalled', (e) => ok(JSON.parse(e.payload)));
      garde = setTimeout(
        () =>
          ko(
            new Arret(
              `fin non atteinte en ${GARDE_MS / 1000} s : ${ou} ; erreurs : ${erreurs.join(' | ') || 'aucune'} ; 404 : ${serveur.manquants.join(', ') || 'aucun'}`,
            ),
          ),
        GARDE_MS,
      );
    });
    fin.catch(() => undefined);
    const pid = await rendu(sessionNavigateur);
    const depart = await releve(cdp, pid);
    const nav = await cdp.send('Page.navigate', { url: ou });
    exiger(!nav.errorText, `navigation refusée : ${nav.errorText}`);
    const signal = await fin;
    const arrivee = await releve(cdp, pid);
    const aLaFin = controle ? await page.evaluate(nombreElements) : undefined;
    await new Promise((d) => setTimeout(d, REPOS_MS));
    const repos = await releve(cdp, pid);
    exiger(
      (await rendu(sessionNavigateur)) === pid,
      'processus de rendu changé',
    );
    const etat = await page.evaluate(etatPage, [r.selecteur, r.titre]);
    exiger(etat.present, `sélecteur absent : ${ou}`);
    exiger(etat.titre === r.texte, `titre « ${etat.titre} » : ${ou}`);
    exiger(!erreurs.length, `erreur de page : ${ou} : ${erreurs.join(' | ')}`);
    exiger(
      !serveur.manquants.length,
      `404 : ${ou} : ${serveur.manquants.join(', ')}`,
    );
    const delta = (a, nom) => (a.m[nom] - depart.m[nom]) * 1000;
    const valeurs = {
      thread: delta(arrivee, 'ThreadTime'),
      processus: arrivee.processus - depart.processus,
      repos: delta(repos, 'ThreadTime'),
      processusRepos: repos.processus - depart.processus,
      script: delta(arrivee, 'ScriptDuration'),
      layout: delta(arrivee, 'LayoutDuration'),
      style: delta(arrivee, 'RecalcStyleDuration'),
      tache: delta(arrivee, 'TaskDuration'),
      horloge: signal.t,
    };
    return { valeurs, etat, aLaFin, jsALaFin: signal.js };
  } finally {
    clearTimeout(garde);
    await context.close();
  }
}

async function avecNavigateur(f) {
  const browser = await lancer();
  try {
    return await f(
      browser,
      await browser.newBrowserCDPSession(),
      browser.version(),
    );
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------- série

const arrondi = (x) => Math.round(x * 1000) / 1000;

/**
 * Passe de chauffe puis `passes` passes. Dans une passe et pour une route, les
 * cibles alternent chargement par chargement (a b, b a, …) ; l'ordre de départ
 * s'inverse une passe sur deux.
 */
async function serie(cibles, attendus) {
  const charge = [loadavg()];
  const echantillons = {};
  for (const route of routes) {
    echantillons[route] = {};
    for (const c of cibles)
      echantillons[route][c.nom] = Object.fromEntries(
        COLONNES.map((k) => [k, []]),
      );
  }
  for (let p = 0; p <= passes; p++) {
    await avecNavigateur(async (browser, session) => {
      for (const route of routes) {
        if (p)
          for (const c of cibles)
            for (const k of COLONNES) echantillons[route][c.nom][k].push([]);
        for (let i = 0; i < chargements; i++) {
          for (const c of (i + p) % 2 ? [...cibles].reverse() : cibles) {
            const { valeurs, etat } = await charger(
              browser,
              session,
              c.serveur,
              route,
              false,
            );
            const attendu = attendus[route][c.nom];
            exiger(
              etat.elements === attendu,
              `${c.nom} ${route} : ${etat.elements} éléments au lieu de ${attendu}`,
            );
            if (p)
              for (const k of COLONNES)
                echantillons[route][c.nom][k][p - 1].push(arrondi(valeurs[k]));
          }
        }
      }
    });
    console.log(
      `  passe ${p || 'de chauffe'} faite, charge ${loadavg()[0].toFixed(2)}`,
    );
  }
  charge.push(loadavg());
  return { charge, echantillons };
}

const resume = (l) => ({
  mediane: arrondi(median(l)),
  min: arrondi(Math.min(...l)),
  max: arrondi(Math.max(...l)),
});

function agreger(cibles, echantillons) {
  const reference = cibles[0].nom;
  return Object.fromEntries(
    routes.map((route) => {
      const parPasse = (nom, k) => echantillons[route][nom][k].map(median);
      return [
        route,
        Object.fromEntries(
          cibles.map(({ nom }) => [
            nom,
            Object.fromEntries(
              COLONNES.map((k) => {
                const v = parPasse(nom, k);
                const ref = parPasse(reference, k);
                return [
                  k,
                  {
                    ...resume(v),
                    passes: v.map(arrondi),
                    ...(nom !== reference && {
                      ecartParPasse: v.map((x, i) =>
                        arrondi((x / ref[i] - 1) * 100),
                      ),
                      ecartDesMedianes: arrondi(
                        (median(v) / median(ref) - 1) * 100,
                      ),
                    }),
                  },
                ];
              }),
            ),
          ]),
        ),
      ];
    }),
  );
}

const signe = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(1)}`;

function afficher(cibles, agregats) {
  for (const route of routes) {
    console.log(`\n${route}`);
    console.table(
      Object.fromEntries(
        cibles.map(({ nom }) => [
          nom,
          Object.fromEntries(
            COLONNES.map((k) => {
              const a = agregats[route][nom][k];
              return [
                k,
                `${a.mediane.toFixed(1)} [${a.min.toFixed(1)} ; ${a.max.toFixed(1)}]`,
              ];
            }),
          ),
        ]),
      ),
    );
    for (const { nom } of cibles.slice(1)) {
      for (const k of ['thread', 'processus', 'repos']) {
        const a = agregats[route][nom][k];
        console.log(
          `${nom} ${k} écart par passe (%) : ${a.ecartParPasse.map(signe).join(' / ')} ; des médianes : ${signe(a.ecartDesMedianes)}`,
        );
      }
    }
  }
}

// ---------------------------------------------------------------- postes

const PAGES = ['complet', 'P2', 'P1', 'P0'];
const AMORCE = /[\w$]+\(\{config:[\w$]+,mode:`production`\}\);(?=export\{)/g;

/** Fabrique en mémoire les pages P0, P1, P2 à partir de la référence. */
async function fabriquer(fichiers, controles) {
  const index = fichiers.get('/index.html').toString('utf8');
  const entrees = [
    ...index.matchAll(
      /<script type="module"[^>]*\ssrc="([^"]+)"[^>]*><\/script>/g,
    ),
  ];
  exiger(entrees.length === 1, `${entrees.length} scripts module dans l'index`);
  const entree = entrees[0][1];
  const source = fichiers.get(entree).toString('utf8');
  const amorces = source.match(AMORCE)?.length ?? 0;
  exiger(amorces === 1, `${amorces} amorces trouvées dans ${entree}`);
  const remplacements = new Map([
    [entree, Buffer.from(source.replace(AMORCE, () => ''))],
  ]);
  const pages = { P0: {}, P1: {}, P2: {} };
  const fichiersRoute = {};
  for (const route of routes) {
    const { corps, js } = controles[route];
    let p0 = index
      .replace(/\s*<script type="module"[^>]*><\/script>/g, () => '')
      .replace(/\s*<link rel="modulepreload"[^>]*>/g, () => '');
    exiger(/<body[^>]*>[\s\S]*<\/body>/.test(p0), '<body> introuvable');
    p0 = p0.replace(
      /(<body[^>]*>)[\s\S]*(<\/body>)/,
      (_, a, b) => a + corps + b,
    );
    const candidats = js.filter(
      (f) =>
        f !== entree &&
        fichiers.get(f).toString('utf8').includes(ROUTES[route].marque),
    );
    exiger(
      candidats.length === 1,
      `${route} : ${candidats.length} fichiers de route (${candidats.join(', ')})`,
    );
    fichiersRoute[route] = candidats[0];
    const tete = (html, ajout) =>
      html.replace('</head>', () => `${ajout}\n  </head>`);
    const p1 = tete(
      p0,
      js
        .map((f) => `<link rel="modulepreload" crossorigin href="${f}">`)
        .join('\n'),
    );
    const p2 = tete(
      p1,
      [entree, candidats[0]]
        .map((f) => `<script type="module" crossorigin src="${f}"></script>`)
        .join('\n'),
    );
    pages.P0[route] = Buffer.from(p0);
    pages.P1[route] = Buffer.from(p1);
    pages.P2[route] = Buffer.from(p2);
  }
  return { pages, remplacements, entree, fichiersRoute };
}

async function mesurerPostes(reference) {
  const fab = await fabriquer(reference.fichiers, reference.controles);
  const cibles = [{ nom: 'complet', serveur: reference.serveur }];
  for (const nom of PAGES.slice(1))
    cibles.push({
      nom,
      serveur: await servir(reference.fichiers, {
        pages: fab.pages[nom],
        remplacements: nom === 'P2' ? fab.remplacements : new Map(),
      }),
    });
  try {
    const attendus = Object.fromEntries(routes.map((r) => [r, {}]));
    const controles = Object.fromEntries(routes.map((r) => [r, {}]));
    await avecNavigateur(async (browser, session) => {
      for (const route of routes) {
        const plein = reference.controles[route];
        for (const c of cibles) {
          const { etat, jsALaFin } = await charger(
            browser,
            session,
            c.serveur,
            route,
            true,
          );
          const ou = `postes ${c.nom} ${route}`;
          exiger(
            etat.elements === plein.elements,
            `${ou} : ${etat.elements} éléments au lieu de ${plein.elements}`,
          );
          exiger(
            etat.hauteur === plein.hauteur,
            `${ou} : main.scrollHeight ${etat.hauteur} au lieu de ${plein.hauteur}`,
          );
          if (c.nom !== 'P0')
            exiger(
              etat.js.join() === plein.js.join(),
              `${ou} : liste de JS différente (${etat.js.length} contre ${plein.js.length})`,
            );
          else exiger(!etat.js.length, `${ou} : du JS est chargé`);
          attendus[route][c.nom] = etat.elements;
          controles[route][c.nom] = {
            elements: etat.elements,
            hauteur: etat.hauteur,
            js: etat.js.length,
            jsALaFin,
          };
          console.log(
            `  ${ou} : ${etat.elements} éléments, ${etat.js.length} JS dont ${jsALaFin} à la fin`,
          );
        }
      }
    });
    const s = await serie(cibles, attendus);
    const agregats = agreger(cibles, s.echantillons);
    afficher(cibles, agregats);
    const postes = {};
    for (const route of routes) {
      const t = (n) => agregats[route][n].thread.passes;
      const diff = (a, b) => t(a).map((x, i) => x - (b ? t(b)[i] : 0));
      postes[route] = Object.fromEntries(
        Object.entries({
          'page seule': diff('P0'),
          'JS lu et compilé': diff('P1', 'P0'),
          'évaluation des modules': diff('P2', 'P1'),
          'démarrage et premier rendu': diff('complet', 'P2'),
          total: diff('complet'),
        }).map(([nom, v]) => [
          nom,
          {
            ms: resume(v),
            partPourcent: resume(v.map((x, i) => (x / t('complet')[i]) * 100)),
          },
        ]),
      );
      console.log(`\npostes ${route}`);
      console.table(
        Object.fromEntries(
          Object.entries(postes[route]).map(([nom, p]) => [
            nom,
            {
              ms: `${p.ms.mediane.toFixed(1)} [${p.ms.min.toFixed(1)} ; ${p.ms.max.toFixed(1)}]`,
              part: `${p.partPourcent.mediane.toFixed(1)} % [${p.partPourcent.min.toFixed(1)} ; ${p.partPourcent.max.toFixed(1)}]`,
            },
          ]),
        ),
      );
    }
    return {
      entree: fab.entree,
      fichiersRoute: fab.fichiersRoute,
      controles,
      ...s,
      agregats,
      postes,
    };
  } finally {
    for (const c of cibles.slice(1)) c.serveur.fermer();
  }
}

// ---------------------------------------------------------------- programme

async function principal() {
  for (const v of variantes) {
    v.fichiers = lire(v.dossier);
    v.sha256 = empreinte(v.fichiers);
    v.serveur = await servir(v.fichiers);
  }
  const [ref] = variantes;
  const aa = variantes.find((v) => v.nom === 'aa');
  exiger(
    ref.sha256 === aa.sha256,
    `${ref.nom} et aa ne sont pas identiques à l'octet`,
  );

  // Contrôles : un chargement non compté par variante et par route.
  const avertissements = [];
  let versionChromium;
  const attendus = {};
  await avecNavigateur(async (browser, session, version) => {
    versionChromium = version;
    for (const route of routes) {
      attendus[route] = {};
      for (const v of variantes) {
        const { etat, aLaFin, jsALaFin } = await charger(
          browser,
          session,
          v.serveur,
          route,
          true,
        );
        const ou = `${v.nom} ${route}`;
        exiger(
          aLaFin === etat.elements,
          `${ou} : ${aLaFin} éléments à la fin, ${etat.elements} au repos`,
        );
        (v.controles ??= {})[route] = { ...etat, jsALaFin };
        attendus[route][v.nom] = etat.elements;
        const normal = (s) => s.replace(/\d{4,}/g, '#');
        if (normal(etat.corps) !== normal(ref.controles[route].corps)) {
          exiger(
            domDifferent.includes(v.nom),
            `${ou} : DOM différent de ${ref.nom}`,
          );
          avertissements.push(`${ou} : DOM différent de ${ref.nom}`);
        }
        console.log(
          `contrôle ${ou} : ${etat.elements} éléments, ${etat.js.length} JS dont ${jsALaFin} à la fin`,
        );
      }
    }
  });
  for (const a of avertissements) console.warn('AVERTISSEMENT', a);

  const rapport = {
    date: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: dirname(new URL(import.meta.url).pathname),
    })
      .toString()
      .trim(),
    chromium: versionChromium,
    node: process.version,
    essai: opt.essai,
    options: { routes, passes, chargements, ralenti, postes: opt.postes },
    variantes: variantes.map((v) => ({
      nom: v.nom,
      dossier: relative(process.cwd(), v.dossier),
      sha256: v.sha256,
    })),
    avertissements,
  };
  const ecrire = () => {
    mkdirSync(dirname(resolve(opt.sortie)), { recursive: true });
    writeFileSync(opt.sortie, JSON.stringify(rapport) + '\n');
  };

  console.log('\nsérie témoin');
  const s = await serie(variantes, attendus);
  const agregats = agreger(variantes, s.echantillons);
  afficher(variantes, agregats);
  rapport.variantes.forEach((r, i) => (r.servi = variantes[i].serveur.servi));
  rapport.temoin = { ...s, agregats };
  const maximum = Math.max(
    ...routes.flatMap((r) => agregats[r].aa.thread.ecartParPasse.map(Math.abs)),
  );
  const complet = Object.keys(ROUTES).every((r) => routes.includes(r));
  rapport.ecartAAMaximalPourcent = maximum;
  rapport.verdict =
    opt.essai || !complet
      ? null
      : maximum <= SEUIL * 100
        ? 'mesurable'
        : 'non mesurable ici';
  console.log(
    `\nécart A/A maximal sur une passe : ${maximum.toFixed(2)} % ; verdict : ${rapport.verdict ?? 'aucun (essai ou route manquante)'}`,
  );
  ecrire();

  if (opt.postes) {
    console.log('\nsérie des postes');
    rapport.postes = await mesurerPostes(ref);
    ecrire();
  }
  console.log(`\nrapport : ${opt.sortie}`);
}

try {
  await principal();
} catch (e) {
  console.error(e instanceof Arret ? `ARRÊT : ${e.message}` : e);
  process.exitCode = 1;
} finally {
  for (const v of variantes) v.serveur?.fermer();
}
