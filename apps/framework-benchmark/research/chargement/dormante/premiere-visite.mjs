// Série B2 de l'étape D1 : la première visite. Cache vide à chaque visite, fichiers
// servis en gzip 9 pour toutes les variantes, réseau ralenti par le protocole de
// débogage. Après `preparer.mjs` :
//
//   node apps/framework-benchmark/research/chargement/dormante/premiere-visite.mjs \
//     --sortie tmp/chargement/d1-visite.json [--repetitions 15] [--reprise]
//
// La sortie est réécrite après chaque visite ; `--reprise` saute les visites
// faites et refuse de continuer si les fichiers servis ont changé.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import {
  ARGUMENTS_CHROMIUM,
  DOSSIERS,
  RACINE,
  ROUTES,
  ecouterErreurs,
  servir,
} from './commun.mjs';

const { values: options } = parseArgs({
  options: {
    repetitions: { type: 'string', default: '15' },
    sortie: { type: 'string', default: 'tmp/chargement/d1-visite.json' },
    reprise: { type: 'boolean', default: false },
  },
});
const REPETITIONS = Number(options.repetitions);
const BLOCS = 3;
const VARIANTES = ['ref', 'aa', 'dormante', 'dormante-repos'];
const GESTES = ['immediat', 'apres5s'];
const DELAI_GESTE_MS = 5000;
// En octets par seconde : 1,6 Mbit/s en descente, 750 kbit/s en montée.
const RESEAU = {
  offline: false,
  latency: 150,
  downloadThroughput: 200_000,
  uploadThroughput: 93_750,
};

const exiger = (condition, message) => {
  if (!condition) throw new Error(message);
};
const dormir = (ms) => new Promise((d) => setTimeout(d, ms));

exiger(
  REPETITIONS > 0 && REPETITIONS % BLOCS === 0,
  `--repetitions : un multiple de ${BLOCS}`,
);

const serveurs = {};
const empreintes = {};
for (const v of VARIANTES) {
  serveurs[v] = await servir(DOSSIERS[v] ?? join(RACINE, 'tmp/chargement', v), {
    cache: true,
    compresse: true,
  });
  const h = createHash('sha256');
  const { fichiers } = serveurs[v];
  for (const nom of [...fichiers.keys()].sort())
    h.update(`${nom}\0${fichiers.get(nom).length}\0`).update(fichiers.get(nom));
  empreintes[v] = h.digest('hex');
}
exiger(empreintes.ref === empreintes.aa, 'ref et aa diffèrent');

const signature = {
  repetitions: REPETITIONS,
  blocs: BLOCS,
  reseau: RESEAU,
  delaiGesteMs: DELAI_GESTE_MS,
  empreintes,
};
let sortie;
if (existsSync(options.sortie)) {
  exiger(options.reprise, `${options.sortie} existe : ajouter --reprise`);
  sortie = JSON.parse(readFileSync(options.sortie, 'utf8'));
  exiger(
    JSON.stringify(sortie.signature) === JSON.stringify(signature),
    'reprise refusée : options ou empreintes différentes',
  );
  sortie.reprises.push({
    date: new Date().toISOString(),
    visitesFaites: Object.keys(sortie.visites).length,
    loadavg: loadavg(),
  });
} else
  sortie = {
    date: new Date().toISOString(),
    signature,
    loadavg: { debut: loadavg() },
    reprises: [],
    visites: {},
  };
const sauver = () => {
  writeFileSync(`${options.sortie}.tmp`, JSON.stringify(sortie));
  renameSync(`${options.sortie}.tmp`, options.sortie);
};
sauver();

// Exécuté dans la page avant tout script. Toutes les dates partent du début de la
// navigation.
function guetteur({ bouton, fini }) {
  if (location.protocol !== 'http:') return;
  // `fini` est une expression écrite dans `commun.mjs`.
  const atteint = new Function(`return ${fini};`);
  const v = (window.__visite = {});
  new PerformanceObserver((liste) => {
    for (const e of liste.getEntries())
      if (e.name === 'first-contentful-paint') v.fcp = e.startTime;
  }).observe({ type: 'paint', buffered: true });
  addEventListener('pointerdown', (e) => (v.geste ??= e.timeStamp), true);
  let vu = false;
  new MutationObserver(() => {
    if (!vu && document.querySelector(bouton)) {
      vu = true;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          v.visible = performance.now();
          // Écouteur en ligne déjà exécuté (pages dormantes).
          v.ecouteurPose = !!document.querySelector(
            'body script:not([src]):not([type])',
          );
        }),
      );
    }
    if (v.geste !== undefined && v.dom === undefined && atteint())
      v.dom = performance.now();
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
}

const compter = (entrees) => ({
  requetes: entrees.length,
  octets: entrees.reduce((s, e) => s + e.octets, 0),
  js: entrees.filter((e) => e.chemin.endsWith('.js')).length,
  jsOctets: entrees
    .filter((e) => e.chemin.endsWith('.js'))
    .reduce((s, e) => s + e.octets, 0),
});

/** Une visite à cache vide : contexte neuf, réseau ralenti, un clic. */
async function visiter(navigateur, variante, route, geste) {
  const r = ROUTES[route];
  const serveur = serveurs[variante];
  const ou = `${variante} ${route} ${geste}`;
  const contexte = await navigateur.newContext({
    viewport: { width: 1280, height: 720 },
  });
  try {
    const page = await contexte.newPage();
    const erreurs = ecouterErreurs(page);
    await page.addInitScript(guetteur, { bouton: r.bouton, fini: r.fini });
    const cdp = await contexte.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.clearBrowserCache');
    await cdp.send('Network.emulateNetworkConditions', RESEAU);
    const debut = serveur.journal.length;
    await page.goto(serveur.url + route, {
      waitUntil: 'commit',
      timeout: 30_000,
    });
    await page.waitForFunction(
      () => window.__visite?.visible !== undefined,
      null,
      {
        timeout: 30_000,
      },
    );
    if (geste === 'apres5s')
      await page.waitForFunction(
        (delai) => performance.now() >= window.__visite.visible + delai,
        DELAI_GESTE_MS,
        { polling: 20, timeout: 20_000 },
      );
    // Même défilement pour toutes les variantes, puis clic sans délai.
    const point = await page.evaluate((selecteur) => {
      const e = document.querySelector(selecteur);
      e.scrollIntoView({ block: 'center', behavior: 'instant' });
      const b = e.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }, r.bouton);
    const coupure = serveur.journal.length;
    await page.mouse.click(point.x, point.y);
    let perdu = false;
    await page
      .waitForFunction(() => window.__visite.dom !== undefined, null, {
        timeout: 15_000,
      })
      .catch(() => (perdu = true));
    // Le réseau est au calme : une seconde sans nouvelle demande.
    let vues;
    do {
      vues = serveur.journal.length;
      await dormir(1000);
    } while (serveur.journal.length !== vues);
    const etat = await page.evaluate(() => ({
      ...window.__visite,
      divergences: window.__divergences,
      reveilMs: window.__reveilMs,
    }));
    const journal = serveur.journal.slice(debut);
    const avant = journal.slice(0, coupure - debut);
    const js = journal.filter((e) => e.chemin.endsWith('.js'));
    const jsAvant = avant.filter((e) => e.chemin.endsWith('.js'));

    exiger(!erreurs.length, `${ou} : ${erreurs.join(' | ')}`);
    exiger(!serveur.manquants.length, `${ou} : 404 ${serveur.manquants}`);
    exiger(
      !etat.divergences?.length,
      `${ou} : divergences ${etat.divergences}`,
    );
    if (variante.startsWith('dormante') && !perdu)
      exiger(Array.isArray(etat.divergences), `${ou} : réveil absent`);
    exiger(js.length > 0, `${ou} : aucun JS livré, le cache n'était pas vide`);

    return {
      variante,
      route,
      geste,
      perdu,
      visible: etat.visible,
      fcp: etat.fcp,
      ecouteurPose: etat.ecouteurPose,
      gesteA: etat.geste,
      dom: etat.dom,
      delai: perdu ? null : etat.dom - etat.geste,
      reveilMs: etat.reveilMs,
      jsDistincts: new Set(js.map((e) => e.chemin)).size,
      avant: compter(avant),
      apres: compter(journal.slice(coupure - debut)),
      // Étalement des demandes de JS d'avant le geste, vu du serveur.
      jsAvantDernierMs: jsAvant.length ? jsAvant.at(-1).t - journal[0].t : null,
      jsAvantEtalementMs: jsAvant.length
        ? jsAvant.at(-1).t - jsAvant[0].t
        : null,
    };
  } finally {
    await contexte.close();
  }
}

const attendus = {};
const parBloc = REPETITIONS / BLOCS;
for (let bloc = 0; bloc < BLOCS; bloc++) {
  const plan = [];
  for (const route of Object.keys(ROUTES))
    for (const geste of GESTES)
      for (let i = 0; i < parBloc; i++) {
        const n = bloc * parBloc + i;
        for (const v of n % 2 ? [...VARIANTES].reverse() : VARIANTES)
          plan.push({
            cle: `${route} ${geste} ${v} ${n}`,
            route,
            geste,
            variante: v,
            bloc,
            n,
          });
      }
  const restantes = plan.filter((p) => !sortie.visites[p.cle]);
  if (!restantes.length) continue;
  // Navigateur neuf à chaque bloc. Sans `--single-threaded`, comme à la série 2 de C2.
  const navigateur = await chromium.launch({ args: ARGUMENTS_CHROMIUM });
  sortie.chromium = navigateur.version();
  try {
    let faite = 0;
    for (const p of restantes) {
      const mesure = await visiter(navigateur, p.variante, p.route, p.geste);
      const groupe = `${p.variante} ${p.route}`;
      attendus[groupe] ??= Object.values(sortie.visites).find(
        (x) => x.variante === p.variante && x.route === p.route,
      )?.jsDistincts;
      attendus[groupe] ??= mesure.jsDistincts;
      exiger(
        mesure.jsDistincts === attendus[groupe],
        `${p.cle} : ${mesure.jsDistincts} JS livrés au lieu de ${attendus[groupe]}`,
      );
      sortie.visites[p.cle] = { ...mesure, bloc: p.bloc, n: p.n };
      sauver();
      if (++faite % 40 === 0 || faite === restantes.length)
        console.log(
          `bloc ${bloc + 1} : ${faite} / ${restantes.length} visites, charge ${loadavg()[0].toFixed(2)}`,
        );
    }
  } finally {
    await navigateur.close();
  }
}
sortie.loadavg.fin = loadavg();
sortie.fini = true;
sauver();
for (const s of Object.values(serveurs)) s.fermer();
console.log(
  `rapport : ${options.sortie}, ${Object.keys(sortie.visites).length} visites`,
);
process.exit(0);
