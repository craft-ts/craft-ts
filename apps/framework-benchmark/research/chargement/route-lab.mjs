// Banc de chargement à froid des routes réelles de la démo (étape C0). Voir README.md.
//   node route-lab.mjs --variantes ref=<dossier>,aa=<dossier>[,c1=<dossier>…]
//     [--routes /counter,/herbier] [--passes 9] [--chargements 15] [--ralenti 1]
//     [--postes] [--essai] [--dom-different <nom>[,<nom>]] [--sortie <fichier.json>]
// Navigation interne, sans rechargement (étape N0) :
//   node route-lab.mjs --mode navigation --variantes ref=<dossier>,aa=<dossier>
//     [--routes …] [--passes 9] [--ecartes 20] [--allers 20] [--sans-transitions]
//     [--repartition] [--reprise] [--essai] [--sortie <fichier.json>]
//     [--navigateur shell|complet|complet-affiche] [--serie-courte]
//     [--pause-en-plus <ms>]
// --navigateur : headless shell (défaut), Chromium complet sans affichage, ou
// Chromium complet avec affichage (à lancer sous xvfb-run). --serie-courte :
// accepte 5 passes au lieu de 9 en navigation, et le JSON le dit (étape T0).
// --pause-en-plus : allonge la pause après chaque trajet, pour qu'une
// transition de vue jouée soit finie avant le trajet suivant. Le JSON le dit.
// --telechargement <nom>[,<nom>] (chargement, étape D1) : variantes qui
// téléchargent leur JS au repos. Trois colonnes de plus, relevées quand tous les
// fichiers sont livrés (`threadTelecharge`, `processusTelecharge`,
// `attenteTelecharge` ; copie de l'arrivée pour les autres), et reprise par
// passe avec --reprise. Sans l'option, colonnes et JSON inchangés.
// Après chaque passe de navigation, <sortie>.partiel garde les passes finies ;
// --reprise continue une série coupée (ou ne refait que la trace).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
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
// Route de départ de la navigation interne. Hors de ROUTES : ce n'est pas une cible.
const DEPART = {
  chemin: '/craft-service/counter',
  selecteur: 'main h1',
  titre: 'main h1',
  texte: 'craftService Counter · provideFnWrapper',
};
// Pause après un aller. /herbier : ses animations d'entrée finissent à 900 ms.
const PAUSE_ALLER_MS = { '/counter': 250, '/herbier': 1000 };
const PAUSE_RETOUR_MS = 250;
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
const TRAJETS = ['aller', 'retour', 'allerRetour'];
const COLONNES_NAV = [
  'thread',
  'script',
  'style',
  'layout',
  'reste',
  'tache',
  'processus',
  'horloge',
  'repos',
  'partScript',
  'partStyle',
  'partLayout',
  'partReste',
];

const { values: opt } = parseArgs({
  options: {
    variantes: { type: 'string' },
    mode: { type: 'string', default: 'chargement' },
    ecartes: { type: 'string', default: '20' },
    allers: { type: 'string', default: '20' },
    'sans-transitions': { type: 'boolean', default: false },
    repartition: { type: 'boolean', default: false },
    reprise: { type: 'boolean', default: false },
    navigateur: { type: 'string', default: 'shell' },
    'serie-courte': { type: 'boolean', default: false },
    'pause-en-plus': { type: 'string', default: '0' },
    routes: { type: 'string', default: '/counter,/herbier' },
    passes: { type: 'string', default: '9' },
    chargements: { type: 'string', default: '15' },
    ralenti: { type: 'string', default: '1' },
    postes: { type: 'boolean', default: false },
    essai: { type: 'boolean', default: false },
    'dom-different': { type: 'string', default: '' },
    telechargement: { type: 'string', default: '' },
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
const ecartes = Number(opt.ecartes);
const allers = Number(opt.allers);
const routes = opt.routes.split(',');
const navigateur = opt.navigateur;
const serieCourte = opt['serie-courte'];
const pauseEnPlus = Number(opt['pause-en-plus']);
const pauseAller = (route) => PAUSE_ALLER_MS[route] + pauseEnPlus;
const pauseRetour = PAUSE_RETOUR_MS + pauseEnPlus;
const domDifferent = opt['dom-different'].split(',').filter(Boolean);
const telechargement = opt.telechargement.split(',').filter(Boolean);
const variantes = (opt.variantes ?? '')
  .split(',')
  .filter(Boolean)
  .map((v) => {
    const i = v.indexOf('=');
    return { nom: v.slice(0, i), dossier: resolve(v.slice(i + 1)) };
  });
exiger(
  ['chargement', 'navigation'].includes(opt.mode),
  `mode inconnu : ${opt.mode}`,
);
exiger(
  ['shell', 'complet', 'complet-affiche'].includes(navigateur),
  `navigateur inconnu : ${navigateur}`,
);
exiger(
  opt.mode !== 'navigation' || (ecartes >= 0 && allers >= 1),
  '--ecartes >= 0 et --allers >= 1',
);
exiger(
  Number.isFinite(pauseEnPlus) &&
    pauseEnPlus >= 0 &&
    (!pauseEnPlus || opt.mode === 'navigation'),
  '--pause-en-plus : un nombre de millisecondes, en mode navigation',
);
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
  opt.essai ||
    (passes >= (opt.mode === 'navigation' && serieCourte ? 5 : 9) &&
      chargements >= 3),
  '--passes >= 9 et --chargements >= 3, sauf avec --essai ou --serie-courte (navigation, 5 passes au moins)',
);

if (telechargement.length) {
  exiger(
    opt.mode === 'chargement' && !opt.postes,
    '--telechargement : mode chargement, sans --postes',
  );
  exiger(
    telechargement.every((n) => variantes.some((v) => v.nom === n)),
    `--telechargement : variante inconnue : ${opt.telechargement}`,
  );
  COLONNES.push('threadTelecharge', 'processusTelecharge', 'attenteTelecharge');
}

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
  // Nombre de `.js` livrés depuis le début du chargement en cours.
  const livres = { js: 0 };
  const serveur = createServer((requete, reponse) => {
    const chemin = decodeURIComponent(
      new URL(requete.url, 'http://x').pathname,
    );
    if (chemin.endsWith('.js')) reponse.on('finish', () => livres.js++);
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
    livres,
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
      // Chromium complet : pas de processus de rendu de réserve en plus.
      ...(navigateur === 'shell' ? [] : ['--renderer-process-limit=1']),
    ],
    ...(navigateur === 'shell'
      ? {}
      : { channel: 'chromium', headless: navigateur === 'complet' }),
  });

// Le Chromium complet rend aussi des pages de son interface (omnibox), que le
// banc ne mesure pas. Un processus peut mourir entre la liste et la lecture.
const rendDeLInterface = (id) => {
  try {
    return readFileSync(`/proc/${id}/cmdline`, 'utf8').includes(
      '--top-chrome-webui',
    );
  } catch {
    return true;
  }
};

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
    const l = processInfo.filter(
      (p) =>
        p.type === 'renderer' &&
        (navigateur === 'shell' || !rendDeLInterface(p.id)),
    );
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

const dormir = (ms) => new Promise((d) => setTimeout(d, ms));
const GARDE_TELECHARGEMENT_MS = 5000;

/**
 * Attend la fin du téléchargement au repos. `attendu` : nombre de `.js` ; `null`
 * au contrôle, où la fin est 400 ms sans nouveau `.js` après le premier.
 */
async function attendreTelechargement(serveur, attendu, ou) {
  const debut = performance.now();
  let vus = serveur.livres.js;
  let depuis = debut;
  while (
    attendu === null
      ? !vus || performance.now() - depuis < REPOS_MS
      : serveur.livres.js < attendu
  ) {
    exiger(
      performance.now() - debut < GARDE_TELECHARGEMENT_MS,
      `téléchargement non fini en ${GARDE_TELECHARGEMENT_MS / 1000} s : ${ou} : ${serveur.livres.js} JS sur ${attendu ?? '?'}`,
    );
    await dormir(5);
    if (serveur.livres.js !== vus) {
      vus = serveur.livres.js;
      depuis = performance.now();
    }
  }
}

/**
 * Charge `route` dans un contexte neuf. Avec `controle`, relève aussi le DOM ;
 * les valeurs de ce chargement ne sont alors pas comptées.
 */
async function charger(
  browser,
  sessionNavigateur,
  serveur,
  route,
  controle,
  // Nombre de `.js` à attendre (`null` : au contrôle) ; absent : pas d'attente.
  jsAttendus,
) {
  const r = ROUTES[route];
  const ou = `${serveur.url}${route}`;
  serveur.manquants.length = 0;
  serveur.livres.js = 0;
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
    let telecharge = arrivee;
    let attente = 0;
    if (jsAttendus !== undefined) {
      const debut = performance.now();
      await attendreTelechargement(serveur, jsAttendus, ou);
      // Le Worker lit le corps puis se ferme.
      await dormir(30);
      telecharge = await releve(cdp, pid);
      attente = performance.now() - debut;
    }
    // `repos` reste pris 400 ms après l'arrivée.
    await new Promise((d) => setTimeout(d, Math.max(0, REPOS_MS - attente)));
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
      ...(telechargement.length && {
        threadTelecharge: delta(telecharge, 'ThreadTime'),
        processusTelecharge: telecharge.processus - depart.processus,
        attenteTelecharge: attente,
      }),
    };
    return {
      valeurs,
      etat,
      aLaFin,
      jsALaFin: signal.js,
      jsLivres: serveur.livres.js,
    };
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
async function serie(cibles, attendus, jsAttendus = {}, reprise) {
  const faites = reprise?.partiel?.passes ?? 0;
  const charge = [reprise?.partiel?.chargeDebut ?? loadavg()];
  const echantillons = {};
  for (const route of routes) {
    echantillons[route] = {};
    for (const c of cibles)
      echantillons[route][c.nom] = Object.fromEntries(
        COLONNES.map((k) => [k, []]),
      );
  }
  if (faites) Object.assign(echantillons, reprise.partiel.echantillons);
  // La chauffe (p = 0) est refaite à chaque processus ; les passes finies, non.
  const restantes = [];
  for (let p = faites + 1; p <= passes; p++) restantes.push(p);
  for (const p of restantes.length ? [0, ...restantes] : []) {
    await avecNavigateur(async (browser, session) => {
      for (const route of routes) {
        if (p)
          for (const c of cibles)
            for (const k of COLONNES) echantillons[route][c.nom][k].push([]);
        for (let i = 0; i < chargements; i++) {
          for (const c of (i + p) % 2 ? [...cibles].reverse() : cibles) {
            const attenduJs = jsAttendus[route]?.[c.nom];
            const { valeurs, etat, jsLivres } = await charger(
              browser,
              session,
              c.serveur,
              route,
              false,
              attenduJs,
            );
            exiger(
              attenduJs === undefined || jsLivres === attenduJs,
              `${c.nom} ${route} : ${jsLivres} JS livrés au lieu de ${attenduJs}`,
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
    if (p) reprise?.sauver({ passes: p, chargeDebut: charge[0], echantillons });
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

function agreger(cibles, echantillons, colonnes = COLONNES) {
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
              colonnes.map((k) => {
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

function afficher(
  cibles,
  agregats,
  colonnes = COLONNES,
  suivies = ['thread', 'processus', 'repos'],
) {
  for (const route of routes) {
    console.log(`\n${route}`);
    console.table(
      Object.fromEntries(
        cibles.map(({ nom }) => [
          nom,
          Object.fromEntries(
            colonnes.map((k) => {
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
      for (const k of suivies) {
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

// ---------------------------------------------------------------- navigation interne

const normal = (s) => s.replace(/\d{4,}/g, '#');
const attendre = (ms) => new Promise((d) => setTimeout(d, ms));
const definition = (route) =>
  route === DEPART.chemin ? DEPART : ROUTES[route];

/**
 * Exécuté dans la page. Fait `history.go(delta)`, attend le titre exact de la
 * route visée puis deux images. `delta` nul : fenêtre vide (deux images).
 */
const agir = ([delta, texte, gardeMs, marquer]) =>
  new Promise((ok) => {
    const t0 = performance.now();
    let garde;
    const finir = () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (marquer) performance.mark('n0-fin');
          clearTimeout(garde);
          ok({
            horloge: performance.now() - t0,
            elements: document.querySelectorAll('*:not(script):not(link)')
              .length,
          });
        }),
      );
    if (!delta) return finir();
    const observateur = new MutationObserver(() => {
      if (document.querySelector('main h1')?.textContent.trim() !== texte)
        return;
      observateur.disconnect();
      finir();
    });
    observateur.observe(document.querySelector('main'), {
      childList: true,
      subtree: true,
    });
    garde = setTimeout(() => {
      observateur.disconnect();
      ok({ erreur: document.querySelector('main h1')?.textContent.trim() });
    }, gardeMs);
    if (marquer) performance.mark('n0-debut');
    history.go(delta);
  });

// Attend le titre exact de la route (chargement à froid et premier clic).
const titrePresent = (page, route) =>
  page.waitForFunction(
    (texte) =>
      document.readyState === 'complete' &&
      document.querySelector('main h1')?.textContent.trim() === texte,
    definition(route).texte,
    { timeout: GARDE_MS, polling: 'raf' },
  );

async function etatDe(page, route) {
  const def = definition(route);
  const etat = await page.evaluate(etatPage, [def.selecteur, def.titre]);
  return { ...etat, chemin: await page.evaluate(() => location.pathname) };
}

/** Même corps, même nombre d'éléments, titre et URL exacts. */
function exigerEtat(etat, attendu, route, ou) {
  exiger(etat.present, `${ou} : sélecteur absent`);
  exiger(
    etat.chemin === route,
    `${ou} : URL ${etat.chemin} au lieu de ${route}`,
  );
  exiger(
    etat.titre === definition(route).texte,
    `${ou} : titre « ${etat.titre} »`,
  );
  exiger(
    etat.elements === attendu.elements,
    `${ou} : ${etat.elements} éléments au lieu de ${attendu.elements}`,
  );
  exiger(normal(etat.corps) === attendu.corps, `${ou} : corps différent`);
}

// Contrôles seulement : compte les appels de transition et leur issue.
const espionVT = () => {
  const origine = document.startViewTransition;
  if (!origine) return;
  window.__vt = [];
  document.startViewTransition = function (cb) {
    const appel = {};
    window.__vt.push(appel);
    const t0 = performance.now();
    const t = origine.call(document, cb);
    t.ready.then(
      () => (appel.ready = 'tenue'),
      (e) => (appel.ready = e.name),
    );
    t.finished.then(
      () => (appel.finiMs = performance.now() - t0),
      (e) => (appel.finiMs = e.name),
    );
    return t;
  };
};
const sansTransition = () => {
  document.startViewTransition = undefined;
};

/** État au chargement à froid d'une route, dans un contexte neuf. */
async function etatAFroid(browser, cible, route) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  try {
    const page = await context.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    if (cible.sansVT) await page.addInitScript(sansTransition);
    cible.serveur.manquants.length = 0;
    const ou = `à froid ${cible.nom} ${route}`;
    await page.goto(`${cible.serveur.url}${route}`);
    await titrePresent(page, route).catch(() => {
      throw new Arret(
        `${ou} : titre non atteint ; erreurs : ${erreurs.join(' | ') || 'aucune'} ; 404 : ${cible.serveur.manquants.join(', ') || 'aucun'}`,
      );
    });
    await attendre(1200);
    const etat = await etatDe(page, route);
    exiger(!erreurs.length, `${ou} : ${erreurs.join(' | ')}`);
    exiger(
      !cible.serveur.manquants.length,
      `${ou} : 404 : ${cible.serveur.manquants.join(', ')}`,
    );
    return etat;
  } finally {
    await context.close();
  }
}

/**
 * Une page chargée une fois sur la route de départ, la première visite de
 * `route` par son lien, puis des allers-retours par l'historique.
 */
async function seanceNavigation(
  browser,
  session,
  cible,
  route,
  froid,
  { ecartes, allers, espion = false, tracer = false },
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const ou = `${cible.nom} ${route}`;
  try {
    const page = await context.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    if (cible.sansVT) await page.addInitScript(sansTransition);
    if (espion) await page.addInitScript(espionVT);
    const { manquants } = cible.serveur;
    manquants.length = 0;
    const sain = () => {
      exiger(!erreurs.length, `${ou} : erreur : ${erreurs.join(' | ')}`);
      exiger(!manquants.length, `${ou} : 404 : ${manquants.join(', ')}`);
    };
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
    await page.goto(`${cible.serveur.url}${DEPART.chemin}`);
    await titrePresent(page, DEPART.chemin);
    await attendre(700);
    const pid = await rendu(session);
    exigerEtat(
      await etatDe(page, DEPART.chemin),
      froid[DEPART.chemin],
      DEPART.chemin,
      `${ou} départ`,
    );
    // Première visite par le vrai lien du panneau, hors mesure.
    await page.click('[data-testid=nav-toggle]');
    await page.mouse.move(1279, 719);
    const lien = `a[data-testid=nav-link][href="${route}"]`;
    await page.waitForSelector(lien);
    exiger((await page.$$(lien)).length === 1, `${ou} : lien non unique`);
    await page.$eval(lien, (a) => a.click());
    await titrePresent(page, route);
    await attendre(1200);
    exigerEtat(await etatDe(page, route), froid[route], route, `${ou} lien`);
    sain();

    const fenetre = async (delta, destination, pause, marquer) => {
      const a = await releve(cdp, pid);
      const r = await page.evaluate(agir, [
        delta,
        definition(destination).texte,
        GARDE_MS,
        marquer,
      ]);
      exiger(
        r.erreur === undefined,
        `${ou} : ${destination} non atteinte en ${GARDE_MS / 1000} s (titre « ${r.erreur} »)`,
      );
      const z = await releve(cdp, pid);
      await attendre(pause);
      const y = await releve(cdp, pid);
      const d = (b, nom) => (b.m[nom] - a.m[nom]) * 1000;
      const v = {
        thread: d(z, 'ThreadTime'),
        script: d(z, 'ScriptDuration'),
        style: d(z, 'RecalcStyleDuration'),
        layout: d(z, 'LayoutDuration'),
        tache: d(z, 'TaskDuration'),
        processus: z.processus - a.processus,
        horloge: r.horloge,
        repos: d(y, 'ThreadTime'),
      };
      return { v, elements: r.elements };
    };
    const trajet = async (delta, destination, pause, marquer) => {
      const f = await fenetre(delta, destination, pause, marquer);
      const etat = await etatDe(page, destination);
      exigerEtat(etat, froid[destination], destination, `${ou} après trajet`);
      exiger(
        f.elements === etat.elements,
        `${ou} : ${f.elements} éléments à la fin, ${etat.elements} après la pause`,
      );
      sain();
      return f.v;
    };
    // L'historique est [départ, cible] : le tour commence par le retour.
    const tour = async (marquer = false) => {
      const retour = await trajet(-1, DEPART.chemin, pauseRetour, marquer);
      const aller = await trajet(1, route, pauseAller(route), marquer);
      return { aller, retour };
    };
    const compteurs = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      const { metrics } = await cdp.send('Performance.getMetrics');
      const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
      return {
        noeuds: m.Nodes,
        ecouteurs: m.JSEventListeners,
        tasOctets: m.JSHeapUsedSize,
      };
    };

    const toursEcartes = [];
    for (let i = 0; i < ecartes; i++) toursEcartes.push(await tour());
    const debut = await compteurs();
    const evenements = [];
    if (tracer) {
      session.on('Tracing.dataCollected', (e) => evenements.push(...e.value));
      await session.send('Tracing.start', {
        transferMode: 'ReportEvents',
        traceConfig: { includedCategories: CATEGORIES_TRACE },
      });
    }
    const tours = [];
    for (let i = 0; i < allers; i++) tours.push(await tour(tracer));
    if (tracer) {
      const fini = new Promise((d) =>
        session.once('Tracing.tracingComplete', d),
      );
      await session.send('Tracing.end');
      await fini;
      session.removeAllListeners('Tracing.dataCollected');
    }
    // Socle du protocole : fenêtres sans navigation, sur la route de départ.
    await trajet(-1, DEPART.chemin, pauseRetour);
    const vides = [];
    for (let i = 0; i < 5; i++)
      vides.push((await fenetre(0, DEPART.chemin, pauseRetour)).v);
    await trajet(1, route, pauseAller(route));
    const fin = await compteurs();
    exiger((await rendu(session)) === pid, `${ou} : processus de rendu changé`);
    sain();
    const transitions = espion
      ? await page.evaluate(() => window.__vt ?? null)
      : undefined;
    const sansVTEffectif = await page.evaluate(
      () => document.startViewTransition === undefined,
    );
    exiger(sansVTEffectif === !!cible.sansVT, `${ou} : startViewTransition`);
    return {
      toursEcartes,
      tours,
      vides,
      debut,
      fin,
      transitions,
      evenements,
    };
  } finally {
    await context.close();
  }
}

/** Colonnes d'un tour pour les trois trajets, avec le reste et les parts. */
function colonnesDuTour({ aller, retour }) {
  const somme = Object.fromEntries(
    Object.keys(aller).map((k) => [k, aller[k] + retour[k]]),
  );
  return Object.fromEntries(
    Object.entries({ aller, retour, allerRetour: somme }).map(([nom, v]) => {
      const reste = v.thread - v.script - v.style - v.layout;
      const part = (x) => (x / v.thread) * 100;
      return [
        nom,
        {
          ...v,
          reste,
          partScript: part(v.script),
          partStyle: part(v.style),
          partLayout: part(v.layout),
          partReste: part(reste),
        },
      ];
    }),
  );
}

// ---------------------------------------------------------------- reprise

/** Écriture atomique : fichier temporaire puis renommage. */
function ecrireAtomique(fichier, objet) {
  mkdirSync(dirname(resolve(fichier)), { recursive: true });
  writeFileSync(`${fichier}.tmp`, JSON.stringify(objet) + '\n');
  renameSync(`${fichier}.tmp`, fichier);
}

const fichierPartiel = () => `${opt.sortie}.partiel`;

const loadavgTexte = () => readFileSync('/proc/loadavg', 'utf8').trim();

/** Ce qui doit être identique pour continuer une série. */
const signature = (options, essai, liste) =>
  JSON.stringify({
    options,
    essai,
    variantes: liste.map((v) => [v.nom, v.sha256]),
  });

/**
 * Sans `--reprise` : série neuve (refus si un fichier partiel serait écrasé).
 * Avec : reprend `<sortie>.partiel`, sinon un JSON final dont la série est faite.
 */
function lireReprise(options) {
  const lireJson = (f) =>
    existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  if (!opt.reprise) {
    exiger(
      !existsSync(fichierPartiel()),
      `${fichierPartiel()} existe : ajouter --reprise, ou le déplacer`,
    );
    return {};
  }
  const attendue = signature(options, opt.essai, variantes);
  const verifier = (x, fichier) =>
    exiger(
      signature(x.options, x.essai, x.variantes) === attendue,
      `reprise refusée : options ou empreintes différentes de celles de ${fichier}`,
    );
  const partiel = lireJson(fichierPartiel());
  if (partiel) {
    verifier(partiel, fichierPartiel());
    return { partiel };
  }
  const final = lireJson(opt.sortie);
  if (
    (final?.etape === 'N0' && final.seances) ||
    (telechargement.length && final?.temoin)
  ) {
    verifier(final, opt.sortie);
    return { final };
  }
  return {};
}

/** Échantillons de toute la série, reconstruits depuis les passes finies. */
function rassembler(cibles, faites) {
  return Object.fromEntries(
    TRAJETS.map((t) => [
      t,
      Object.fromEntries(
        routes.map((route) => [
          route,
          Object.fromEntries(
            cibles.map((c) => [
              c.nom,
              Object.fromEntries(
                COLONNES_NAV.map((k) => [
                  k,
                  faites.map((x) => x.echantillons[t][route][c.nom][k]),
                ]),
              ),
            ]),
          ),
        ]),
      ),
    ]),
  );
}

async function serieNavigation(cibles, froid, partiel, options) {
  const etat = partiel ?? {
    options,
    essai: opt.essai,
    variantes: variantes.map(({ nom, sha256 }) => ({ nom, sha256 })),
    chargeDebut: loadavg(),
    reprises: [],
    passesFaites: [],
  };
  const faites = etat.passesFaites;
  if (partiel) {
    const passe = faites.length < passes ? faites.length + 1 : null;
    etat.reprises.push({ heure: new Date().toISOString(), passe });
    ecrireAtomique(fichierPartiel(), etat);
    console.log(
      `reprise : ${faites.length} passes finies gardées, suite à la passe ${passe ?? '(aucune)'}`,
    );
  }
  const arrondir = (o) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, arrondi(v)]));
  // La chauffe (p = 0) est refaite à chaque processus ; les passes finies, non.
  // L'ordre en miroir dépend du numéro `p` de la passe.
  const restantes = [];
  for (let p = faites.length + 1; p <= passes; p++) restantes.push(p);
  for (const p of restantes.length ? [0, ...restantes] : []) {
    const echantillons = Object.fromEntries(
      TRAJETS.map((t) => [
        t,
        Object.fromEntries(
          routes.map((route) => [
            route,
            Object.fromEntries(
              cibles.map((c) => [
                c.nom,
                Object.fromEntries(COLONNES_NAV.map((k) => [k, []])),
              ]),
            ),
          ]),
        ),
      ]),
    );
    const seances = [];
    const debutPasse = {
      heure: new Date().toISOString(),
      loadavg: loadavgTexte(),
    };
    await avecNavigateur(async (browser, session) => {
      for (const route of routes) {
        // Ordre en miroir, départ inversé une passe sur deux.
        const tete =
          p % 2 || cibles.length < 2
            ? cibles
            : [cibles[1], cibles[0], ...cibles.slice(2)];
        for (const [rang, c] of [...tete, ...[...tete].reverse()].entries()) {
          const s = await seanceNavigation(browser, session, c, route, froid, {
            ecartes,
            allers,
          });
          if (!p) continue;
          for (const tour of s.tours) {
            const colonnes = colonnesDuTour(tour);
            for (const t of TRAJETS)
              for (const k of COLONNES_NAV)
                echantillons[t][route][c.nom][k].push(colonnes[t][k]);
          }
          const brut = (tours, sens) => ({
            ...Object.fromEntries(
              Object.keys(tours[0]?.[sens] ?? {}).map((k) => [
                k,
                tours.map((x) => arrondi(x[sens][k])),
              ]),
            ),
          });
          seances.push({
            passe: p,
            route,
            cible: c.nom,
            rang,
            ecartesThread: {
              aller: s.toursEcartes.map((x) => arrondi(x.aller.thread)),
              retour: s.toursEcartes.map((x) => arrondi(x.retour.thread)),
            },
            aller: brut(s.tours, 'aller'),
            retour: brut(s.tours, 'retour'),
            vides: s.vides.map(arrondir),
            debut: s.debut,
            fin: s.fin,
          });
        }
      }
    });
    if (p) {
      faites.push({
        passe: p,
        debut: debutPasse,
        fin: { heure: new Date().toISOString(), loadavg: loadavgTexte() },
        echantillons,
        seances,
      });
      ecrireAtomique(fichierPartiel(), etat);
    }
    console.log(
      `  passe ${p || 'de chauffe'} faite, charge ${loadavg()[0].toFixed(2)}`,
    );
  }
  return {
    charge: [etat.chargeDebut, loadavg()],
    reprises: etat.reprises,
    passes: faites.map(({ passe, debut, fin }) => ({ passe, debut, fin })),
    echantillons: rassembler(cibles, faites),
    seances: faites.flatMap((x) => x.seances),
  };
}

// Trace : temps propre du fil principal entre les marques, par poste.
const CATEGORIES_TRACE = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'v8',
  'v8.execute',
  'toplevel',
  'blink.user_timing',
];
const POSTES_TRACE = [
  [
    'compilation',
    /^(v8\.compile|v8\.parse|V8\.Compile|V8\.Parse|v8\.produce|V8\.Preparse|v8\.wasm)|CompileModule|CompileCode/i,
  ],
  ['ramasse-miettes', /GC|Scaveng|BlinkGC/],
  [
    'javascript',
    /^(v8\.callFunction|FunctionCall|RunMicrotasks|EvaluateScript|TimerFire|FireAnimationFrame|EventDispatch)$/,
  ],
  ['style', /^UpdateLayoutTree$/],
  ['miseEnPage', /^(Layout|HitTest)$/],
  ['dessin', /^(PrePaint|Paint|PaintImage|Layerize|UpdateLayer|Commit)$/],
];
const NOMS_POSTES = [...POSTES_TRACE.map(([n]) => n), 'reste'];

/** Une entrée par fenêtre, dans l'ordre : retour, aller, retour, aller… */
function fenetresDeTrace(evenements) {
  const marques = evenements
    .filter((e) => e.name === 'n0-debut' || e.name === 'n0-fin')
    .sort((a, b) => a.ts - b.ts);
  exiger(
    marques.length && !(marques.length % 2),
    `${marques.length} marques dans la trace`,
  );
  exiger(
    marques.every((m) => m.tts !== undefined),
    'marques sans horloge de fil (tts)',
  );
  const fil = `${marques[0].pid}:${marques[0].tid}`;
  const duFil = evenements
    .filter(
      (e) =>
        e.ph === 'X' &&
        `${e.pid}:${e.tid}` === fil &&
        e.tts !== undefined &&
        e.tdur !== undefined,
    )
    .sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const fenetres = [];
  for (let i = 0; i < marques.length; i += 2) {
    exiger(
      marques[i].name === 'n0-debut' && marques[i + 1].name === 'n0-fin',
      'marques mal appariées',
    );
    const A = marques[i].tts;
    const Z = marques[i + 1].tts;
    const postes = Object.fromEntries(NOMS_POSTES.map((n) => [n, 0]));
    const noms = {};
    const pile = [];
    for (const e of duFil) {
      // Durée coupée aux marques, sur l'horloge du fil.
      const d = Math.min(e.tts + e.tdur, Z) - Math.max(e.tts, A);
      if (d <= 0) continue;
      while (pile.length && pile.at(-1).e.ts + pile.at(-1).e.dur <= e.ts)
        pile.pop();
      const parent = pile.at(-1);
      let poste =
        POSTES_TRACE.find(([, re]) => re.test(e.name))?.[0] ?? 'reste';
      // Un événement non classé prend le poste de son parent.
      if (poste === 'reste' && parent) poste = parent.poste;
      if (parent) {
        postes[parent.poste] -= d / 1000;
        noms[parent.e.name] -= d / 1000;
      }
      postes[poste] += d / 1000;
      noms[e.name] = (noms[e.name] ?? 0) + d / 1000;
      pile.push({ e, poste });
    }
    fenetres.push({ postes, noms });
  }
  return fenetres;
}

const moyenne = (l) => l.reduce((a, b) => a + b, 0) / l.length;

/** 5 séances de la référence par route, sous trace, hors décision. */
async function repartition(cible, froid, nombre) {
  const resultat = {};
  for (const route of routes) {
    const seancesTrace = [];
    await avecNavigateur(async (browser, session) => {
      for (let n = 0; n < nombre; n++) {
        const s = await seanceNavigation(
          browser,
          session,
          cible,
          route,
          froid,
          { ecartes, allers, tracer: true },
        );
        const fenetres = fenetresDeTrace(s.evenements);
        exiger(
          fenetres.length === 2 * allers,
          `${fenetres.length} fenêtres tracées au lieu de ${2 * allers}`,
        );
        const parTrajet = {};
        const noms = {};
        for (const t of TRAJETS) {
          const par = s.tours.map((tour, i) => {
            const f = {
              retour: [fenetres[2 * i]],
              aller: [fenetres[2 * i + 1]],
              allerRetour: [fenetres[2 * i], fenetres[2 * i + 1]],
            }[t];
            return {
              postes: Object.fromEntries(
                NOMS_POSTES.map((k) => [
                  k,
                  f.reduce((q, x) => q + x.postes[k], 0),
                ]),
              ),
              thread: colonnesDuTour(tour)[t].thread,
            };
          });
          const somme = (x) => NOMS_POSTES.reduce((q, k) => q + x.postes[k], 0);
          parTrajet[t] = {
            thread: moyenne(par.map((x) => x.thread)),
            trace: moyenne(par.map(somme)),
            postes: Object.fromEntries(
              NOMS_POSTES.map((k) => [k, moyenne(par.map((x) => x.postes[k]))]),
            ),
          };
        }
        for (const f of fenetres)
          for (const [k, v] of Object.entries(f.noms))
            noms[k] = (noms[k] ?? 0) + v / allers;
        seancesTrace.push({ ...parTrajet, noms });
      }
    });
    resultat[route] = { seances: seancesTrace };
    for (const t of TRAJETS) {
      const l = seancesTrace.map((s) => s[t]);
      resultat[route][t] = {
        ms: Object.fromEntries(
          NOMS_POSTES.map((k) => [k, resume(l.map((x) => x.postes[k]))]),
        ),
        partPourcent: Object.fromEntries(
          NOMS_POSTES.map((k) => [
            k,
            resume(l.map((x) => (x.postes[k] / x.trace) * 100)),
          ]),
        ),
        traceMs: resume(l.map((x) => x.trace)),
        threadMs: resume(l.map((x) => x.thread)),
        traceSurThread: resume(l.map((x) => x.trace / x.thread)),
      };
      const a = resultat[route][t];
      console.log(
        `\ntrace ${route} ${t} : trace ${a.traceMs.mediane} ms, ThreadTime ${a.threadMs.mediane} ms, rapport ${a.traceSurThread.mediane}${a.traceSurThread.mediane < 0.9 ? ' (SOUS 0,9)' : ''}`,
      );
      console.table(
        Object.fromEntries(
          NOMS_POSTES.map((k) => [
            k,
            {
              ms: a.ms[k].mediane,
              part: `${a.partPourcent[k].mediane} [${a.partPourcent[k].min} ; ${a.partPourcent[k].max}]`,
            },
          ]),
        ),
      );
    }
    console.log(`  trace ${route} faite, charge ${loadavg()[0].toFixed(2)}`);
  }
  return resultat;
}

async function principalNavigation() {
  const [ref] = variantes;
  const cibles = variantes.map((v) => ({ nom: v.nom, serveur: v.serveur }));
  if (opt['sans-transitions'])
    cibles.push({ nom: 'sansVT', serveur: ref.serveur, sansVT: true });
  const toutes = [DEPART.chemin, ...routes];
  const options = {
    routes,
    passes,
    ecartes,
    allers,
    sansTransitions: opt['sans-transitions'],
    repartition: opt.repartition,
    // Absents par défaut : la reprise des anciens fichiers reste valide, et
    // deux navigateurs ne se mélangent pas dans une série.
    ...(navigateur === 'shell' ? {} : { navigateur }),
    ...(serieCourte ? { serieCourte } : {}),
    ...(pauseEnPlus ? { pauseEnPlus } : {}),
  };
  const { partiel, final } = lireReprise(options);
  if (final && (final.repartition || !opt.repartition)) {
    console.log(`rien à faire : ${opt.sortie} est complet`);
    return;
  }

  // Contrôles avant tout chronométrage.
  const froid = {};
  const controles = {};
  let versionChromium;
  let preuveNavigateur;
  await avecNavigateur(async (browser, session, version) => {
    versionChromium = version;
    // Hors défaut : quel binaire a réellement tourné (la version ne le dit pas).
    if (options.navigateur || options.serieCourte) {
      const { processInfo } = await session.send('SystemInfo.getProcessInfo');
      const { id } = processInfo.find((p) => p.type === 'browser');
      preuveNavigateur = {
        executable: readlinkSync(`/proc/${id}/exe`),
        userAgent: (await session.send('Browser.getVersion')).userAgent,
        display: process.env.DISPLAY ?? null,
      };
    }
    for (const c of cibles) {
      for (const route of toutes) {
        const etat = await etatAFroid(browser, c, route);
        const attendu = { elements: etat.elements, corps: normal(etat.corps) };
        froid[route] ??= attendu;
        exigerEtat(etat, froid[route], route, `à froid ${c.nom} ${route}`);
      }
      for (const route of routes) {
        const s = await seanceNavigation(browser, session, c, route, froid, {
          ecartes: 0,
          allers: 3,
          espion: true,
        });
        const appels = s.transitions;
        (controles[c.nom] ??= {})[route] = {
          elements: froid[route].elements,
          elementsDepart: froid[DEPART.chemin].elements,
          debut: s.debut,
          fin: s.fin,
          transitions: appels && {
            appels: appels.length,
            ready: [...new Set(appels.map((a) => a.ready))],
            finiMs: appels.map((a) =>
              typeof a.finiMs === 'number' ? arrondi(a.finiMs) : a.finiMs,
            ),
          },
        };
        console.log(
          `contrôle ${c.nom} ${route} : ${froid[route].elements} / ${froid[DEPART.chemin].elements} éléments, ${appels ? appels.length : 0} appels de transition`,
        );
      }
    }
  });

  let rapport;
  const ecrire = () => ecrireAtomique(opt.sortie, rapport);
  const tracer = async () => {
    console.log('\nrépartition par la trace');
    rapport.repartition = await repartition(
      cibles[0],
      froid,
      opt.essai ? 1 : 5,
    );
    rapport.chargeApresTrace = loadavg();
  };
  if (final) {
    // La série est faite : seule la trace manque.
    rapport = final;
    rapport.reprises.push({ heure: new Date().toISOString(), passe: 'trace' });
    await tracer();
    ecrire();
    console.log(`\nrapport : ${opt.sortie}`);
    return;
  }

  rapport = {
    etape: 'N0',
    date: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: dirname(new URL(import.meta.url).pathname),
    })
      .toString()
      .trim(),
    chromium: versionChromium,
    ...(preuveNavigateur ? { preuveNavigateur } : {}),
    ...(serieCourte ? { serieCourte } : {}),
    node: process.version,
    essai: opt.essai,
    options,
    depart: DEPART.chemin,
    pausesMs: {
      aller: PAUSE_ALLER_MS,
      retour: PAUSE_RETOUR_MS,
      ...(pauseEnPlus ? { enPlus: pauseEnPlus } : {}),
    },
    variantes: variantes.map((v) => ({
      nom: v.nom,
      dossier: relative(process.cwd(), v.dossier),
      sha256: v.sha256,
    })),
    controles,
    avertissements: [],
  };
  console.log('\nsérie de navigation');
  const s = await serieNavigation(cibles, froid, partiel, options);
  rapport.reprises = s.reprises;
  rapport.passes = s.passes;
  rapport.charge = s.charge;
  rapport.seances = s.seances;
  for (const x of s.seances)
    for (const k of ['noeuds', 'ecouteurs'])
      if (x.debut[k] !== x.fin[k])
        rapport.avertissements.push(
          `passe ${x.passe} ${x.cible} ${x.route} : ${k} ${x.debut[k]} puis ${x.fin[k]}`,
        );
  rapport.agregats = {};
  rapport.temoin = {};
  rapport.transitions = {};
  for (const t of TRAJETS) {
    const agregats = agreger(cibles, s.echantillons[t], COLONNES_NAV);
    rapport.agregats[t] = agregats;
    console.log(`\n=== ${t}`);
    afficher(cibles, agregats, COLONNES_NAV, ['thread']);
    for (const route of routes) {
      const aa = agregats[route].aa.thread;
      const maximum = Math.max(...aa.ecartParPasse.map(Math.abs));
      (rapport.temoin[route] ??= {})[t] = {
        ecartParPassePourcent: aa.ecartParPasse,
        maximumAbsoluPourcent: maximum,
        ecartDesMedianesPourcent: aa.ecartDesMedianes,
      };
      console.log(
        `témoin ${route} ${t} : maximum ${maximum} %, des médianes ${aa.ecartDesMedianes} %`,
      );
      if (!opt['sans-transitions']) continue;
      const a = agregats[route].ref;
      const b = agregats[route].sansVT;
      const poids = a.thread.passes.map((x, i) =>
        arrondi((1 - b.thread.passes[i] / x) * 100),
      );
      (rapport.transitions[route] ??= {})[t] = {
        poidsParPassePourcent: poids,
        ...resume(poids),
        temoinMaximumPourcent: maximum,
        distingueDuBruit: median(poids) > maximum,
        differencesDesMedianesMs: Object.fromEntries(
          ['thread', 'script', 'style', 'layout', 'reste'].map((k) => [
            k,
            arrondi(a[k].mediane - b[k].mediane),
          ]),
        ),
      };
      console.log(
        `transitions ${route} ${t} : ${median(poids).toFixed(1)} % [${Math.min(...poids)} ; ${Math.max(...poids)}], témoin ${maximum} %`,
      );
    }
  }
  for (const a of rapport.avertissements) console.warn('AVERTISSEMENT', a);
  ecrire();
  rmSync(fichierPartiel(), { force: true });

  if (opt.repartition) {
    await tracer();
    ecrire();
  }
  console.log(`\nrapport : ${opt.sortie}`);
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
  if (opt.mode === 'navigation') return principalNavigation();

  const options = {
    routes,
    passes,
    chargements,
    ralenti,
    postes: opt.postes,
    ...(telechargement.length && { telechargement }),
  };
  const { partiel, final } = telechargement.length ? lireReprise(options) : {};
  if (final) {
    console.log(`série déjà faite : ${opt.sortie}`);
    return;
  }
  const jsAttendus = {};

  // Contrôles : un chargement non compté par variante et par route.
  const avertissements = [];
  let versionChromium;
  const attendus = {};
  await avecNavigateur(async (browser, session, version) => {
    versionChromium = version;
    for (const route of routes) {
      attendus[route] = {};
      for (const v of variantes) {
        const auRepos = telechargement.includes(v.nom);
        const { etat, aLaFin, jsALaFin, jsLivres } = await charger(
          browser,
          session,
          v.serveur,
          route,
          true,
          auRepos ? null : undefined,
        );
        const ou = `${v.nom} ${route}`;
        if (auRepos) {
          exiger(jsLivres > 0, `${ou} : aucun JS téléchargé au repos`);
          (jsAttendus[route] ??= {})[v.nom] = jsLivres;
          console.log(`contrôle ${ou} : ${jsLivres} JS téléchargés au repos`);
        }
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
    options,
    ...(telechargement.length && { jsAttendus }),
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
  let reprise;
  if (telechargement.length) {
    const reprises = partiel?.reprises ?? [];
    if (partiel) {
      reprises.push({
        heure: new Date().toISOString(),
        passe: partiel.passes + 1,
      });
      console.log(`reprise : ${partiel.passes} passes finies gardées`);
    }
    rapport.reprises = reprises;
    reprise = {
      partiel,
      sauver: (etat) =>
        ecrireAtomique(fichierPartiel(), {
          options,
          essai: opt.essai,
          variantes: variantes.map(({ nom, sha256 }) => ({ nom, sha256 })),
          reprises,
          ...etat,
        }),
    };
  }
  const s = await serie(variantes, attendus, jsAttendus, reprise);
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
  if (telechargement.length) rmSync(fichierPartiel(), { force: true });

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
