// Sonde des transitions de vue du routeur (étape T0). Voir README.md.
//   node sonde-transitions.mjs --mode a|b|c [--dossier tmp/chargement/ref]
//     [--allers 20] [--contre-epreuve] --sortie <fichier.json>
// a : headless shell (celui du banc) ; b : Chromium complet sans affichage ;
// c : Chromium complet avec affichage (à lancer sous xvfb-run).
// Elle ne modifie ni libs/ ni la démo : tout passe par addInitScript.
import {
  existsSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { loadavg } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values: opt } = parseArgs({
  options: {
    mode: { type: 'string' },
    dossier: { type: 'string', default: 'tmp/chargement/ref' },
    allers: { type: 'string', default: '20' },
    'contre-epreuve': { type: 'boolean', default: false },
    sortie: { type: 'string' },
  },
});
if (!['a', 'b', 'c'].includes(opt.mode) || !opt.sortie)
  throw new Error('--mode a|b|c et --sortie sont obligatoires');
const allers = Number(opt.allers);
const contreEpreuve = opt['contre-epreuve'];
const DELAI_CONTRE_EPREUVE_MS = 500;

const DEPART = {
  chemin: '/craft-service/counter',
  titre: 'craftService Counter · provideFnWrapper',
};
const ROUTES = { '/counter': 'Counter', '/herbier': 'Herbier design system' };

// ---------------------------------------------------------------- serveur
const MIME = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
const racine = resolve(opt.dossier);
const fichier = (chemin) => {
  const f = join(racine, chemin);
  return existsSync(f) && statSync(f).isFile() ? f : null;
};
const serveur = createServer((requete, reponse) => {
  const chemin = decodeURIComponent(new URL(requete.url, 'http://x').pathname);
  let f = fichier(chemin);
  if (!f && !chemin.startsWith('/assets/'))
    f = fichier(`${chemin}/index.html`) ?? fichier('/index.html');
  if (!f) {
    reponse.statusCode = 404;
    return reponse.end();
  }
  reponse.setHeader('cache-control', 'no-store');
  reponse.setHeader(
    'content-type',
    MIME[extname(f)] ?? 'application/octet-stream',
  );
  reponse.end(readFileSync(f));
});
await new Promise((d) => serveur.listen(0, '127.0.0.1', d));
const url = `http://127.0.0.1:${serveur.address().port}`;

// ---------------------------------------------------------------- navigateur
const browser = await chromium.launch({
  // Les mêmes arguments que route-lab.mjs.
  args: [
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
    '--js-flags=--single-threaded',
  ],
  ...(opt.mode === 'a'
    ? {}
    : { channel: 'chromium', headless: opt.mode === 'b' }),
});
const session = await browser.newBrowserCDPSession();
const { processInfo } = await session.send('SystemInfo.getProcessInfo');
const pid = processInfo.find((p) => p.type === 'browser').id;
const preuve = {
  version: browser.version(),
  userAgent: (await session.send('Browser.getVersion')).userAgent,
  executable: readlinkSync(`/proc/${pid}/exe`),
  argumentsAffichage: readFileSync(`/proc/${pid}/cmdline`, 'utf8')
    .split('\0')
    .filter((a) => /headless|ozone/.test(a)),
  display: process.env.DISPLAY ?? null,
};

// ---------------------------------------------------------------- espion
// Passif : il enveloppe startViewTransition et skipTransition, rien d'autre.
// La contre-épreuve, à part, retarde en plus la microtâche du repli.
function espion({ retardRepliMs }) {
  const origine = document.startViewTransition;
  if (!origine) return;
  window.__vt = [];
  const animations = () =>
    document
      .getAnimations()
      .filter((a) => a.effect?.pseudoElement?.startsWith('::view-transition'));
  // Ce que montre le DOM : titre et taille de <main>.
  const dom = () => {
    const main = document.querySelector('main');
    const titre = main?.querySelector('h1')?.textContent.trim() ?? '';
    return `${titre}|${main?.innerHTML.length ?? 0}`;
  };
  const parTransition = new WeakMap();
  const saut = ViewTransition.prototype.skipTransition;
  ViewTransition.prototype.skipTransition = function () {
    parTransition.get(this)?.noter('saut');
    return saut.call(this);
  };
  let armer = false;
  if (retardRepliMs) {
    const file = window.queueMicrotask;
    window.queueMicrotask = (f) => {
      if (!armer) return file.call(window, f);
      armer = false;
      setTimeout(f, retardRepliMs);
    };
  }
  document.startViewTransition = function (maj) {
    const t0 = performance.now();
    const x = {
      evenements: [],
      dom: {},
      images: 0,
      imagesAnimees: 0,
      animationsMax: 0,
      pseudos: [],
      visibilite: document.visibilityState,
      fini: false,
    };
    const noter = (nom) => {
      x.evenements.push([nom, +(performance.now() - t0).toFixed(1)]);
      x.dom[nom] = dom();
    };
    window.__vt.push(x);
    noter('appel');
    const t = origine.call(document, () => {
      noter('maj-debut');
      const r = maj();
      noter('maj-fin');
      return r;
    });
    parTransition.set(t, { noter });
    if (retardRepliMs) {
      armer = true;
      Promise.resolve().then(() => (armer = false));
    }
    const voir = () => {
      const a = animations();
      if (a.length > x.animationsMax) {
        x.animationsMax = a.length;
        x.pseudos = a.map(
          (n) => `${n.effect.pseudoElement} ${n.effect.getTiming().duration}`,
        );
      }
      return a.length;
    };
    t.ready.then(
      () => {
        x.ready = 'tenue';
        noter('ready');
        voir();
      },
      (e) => {
        x.ready = `${e.name}: ${e.message}`;
        noter('ready-rejet');
      },
    );
    const fin = (nom) => () => {
      x.finished = nom;
      x.finiMs = +(performance.now() - t0).toFixed(1);
      noter(nom);
      x.fini = true;
    };
    t.finished.then(fin('finished'), fin('finished-rejet'));
    const image = () => {
      if (!x.images) noter('image1');
      x.images++;
      if (voir()) x.imagesAnimees++;
      if (!x.fini) requestAnimationFrame(image);
    };
    requestAnimationFrame(image);
    return t;
  };
}

// ---------------------------------------------------------------- lecture
const noms = (x) => x.evenements.map((e) => e[0]);

/** Un appel : le navigateur a-t-il appelé la fonction avant le repli ? */
function juger(x) {
  const ordre = noms(x);
  const saut = ordre.indexOf('saut');
  const maj = ordre.indexOf('maj-debut');
  return {
    ordre: ordre.join(' > '),
    navigateurAvantRepli: maj !== -1 && (saut === -1 || maj < saut),
    // Le DOM a déjà changé au saut et la fonction native n'y touche plus.
    valideParRepli:
      saut !== -1 &&
      x.dom.saut !== x.dom.appel &&
      (maj === -1 || x.dom['maj-fin'] === x.dom['maj-debut']),
  };
}

const compter = (liste) =>
  liste.reduce((o, k) => ((o[k] = (o[k] ?? 0) + 1), o), {});
const bornes = (l) => {
  if (!l.length) return null;
  const t = [...l].sort((a, b) => a - b);
  return { min: t[0], mediane: t[Math.floor(t.length / 2)], max: t.at(-1) };
};

function resumer(appels) {
  const juges = appels.map((x) => ({ ...x, ...juger(x) }));
  return {
    appels: juges.length,
    navigateurAvantRepli: juges.filter((x) => x.navigateurAvantRepli).length,
    sauts: juges.filter((x) => noms(x).includes('saut')).length,
    valideParRepli: juges.filter((x) => x.valideParRepli).length,
    majNavigateur: juges.filter((x) => noms(x).includes('maj-debut')).length,
    ready: compter(juges.map((x) => x.ready)),
    finished: compter(juges.map((x) => x.finished)),
    finiMs: bornes(juges.map((x) => x.finiMs)),
    appelsAvecAnimation: juges.filter((x) => x.animationsMax > 0).length,
    imagesAnimees: bornes(juges.map((x) => x.imagesAnimees)),
    pseudos: [...new Set(juges.flatMap((x) => x.pseudos))],
    visibilite: compter(juges.map((x) => x.visibilite)),
    ordres: compter(juges.map((x) => x.ordre)),
    exemple: juges[0] && {
      evenements: juges[0].evenements,
      dom: juges[0].dom,
    },
  };
}

// ---------------------------------------------------------------- parcours
const erreurs = [];
async function ouvrir() {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => erreurs.push(e.message));
  await page.addInitScript(espion, {
    retardRepliMs: contreEpreuve ? DELAI_CONTRE_EPREUVE_MS : 0,
  });
  return { context, page };
}
const titre = (page, texte) =>
  page.waitForFunction(
    (t) => document.querySelector('main h1')?.textContent.trim() === t,
    texte,
  );
/** Attend que chaque appel soit fini, puis rend et vide la liste. */
async function prendre(page) {
  await page.waitForFunction(() => window.__vt.every((x) => x.fini));
  return page.evaluate(() => window.__vt.splice(0));
}

/** Transition native sans repli, sur la même page : la sonde doit la voir. */
async function temoinPositif(page) {
  await page.evaluate(async () => {
    const t = document.startViewTransition(() => {
      document.querySelector('main h1').textContent = 'Témoin';
    });
    await t.finished;
  });
  const r = resumer(await prendre(page));
  return {
    ...r,
    recevable: r.ready.tenue === 1 && r.appelsAvecAnimation === 1,
  };
}

const routes = {};
for (const [route, attendu] of Object.entries(ROUTES)) {
  const { context, page } = await ouvrir();
  await page.goto(`${url}${DEPART.chemin}`);
  await titre(page, DEPART.titre);
  await page.waitForTimeout(700);
  const mouvementReduit = await page.evaluate(
    () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const chargement = resumer(await prendre(page));
  await page.click('[data-testid=nav-toggle]');
  await page.mouse.move(1279, 719);
  const lien = `a[data-testid=nav-link][href="${route}"]`;
  await page.waitForSelector(lien);
  await page.$eval(lien, (a) => a.click());
  await titre(page, attendu);
  await page.waitForTimeout(1200);
  const premiereVisite = resumer(await prendre(page));

  const appels = [];
  const appelsParNavigation = [];
  for (let i = 0; i < 2 * allers; i++) {
    const retour = i % 2 === 0;
    await page.evaluate((d) => history.go(d), retour ? -1 : 1);
    await titre(page, retour ? DEPART.titre : attendu);
    await page.waitForTimeout(600);
    const n = await prendre(page);
    appelsParNavigation.push(n.length);
    appels.push(...n);
  }
  routes[route] = {
    mouvementReduit,
    chargement,
    premiereVisite,
    navigations: {
      nombre: 2 * allers,
      appelsParNavigation: compter(appelsParNavigation),
      ...resumer(appels),
    },
    temoinPositif: await temoinPositif(page),
  };
  await context.close();
}

// /view-transitions : la route avec chargeur lent et élément partagé.
const vt = {};
{
  const { context, page } = await ouvrir();
  await page.goto(`${url}/view-transitions`);
  const lien = 'a[href="/view-transitions/aurora"]';
  await page.waitForSelector(lien);
  await page.waitForTimeout(700);
  await prendre(page);
  const etape = async (nom, geste, ms) => {
    await geste();
    await page.waitForTimeout(ms);
    vt[nom] = {
      chemin: await page.evaluate(() => location.pathname),
      ...resumer(await prendre(page)),
    };
  };
  await etape('premiereVisiteLente', () => page.click(lien), 5000);
  await etape('retour', () => page.goBack(), 1500);
  await etape('revisite', () => page.click(lien), 1500);
  await etape('lienRetour', () => page.click('[data-testid=vt-back]'), 1500);
  vt.temoinPositif = await temoinPositif(page);
  await context.close();
}

await browser.close();
serveur.close();

const rapport = {
  date: new Date().toISOString(),
  mode: opt.mode,
  contreEpreuve: contreEpreuve
    ? {
        delaiMs: DELAI_CONTRE_EPREUVE_MS,
        nature:
          'observation de comportement, pas une mesure de la voie 2 du correctif',
      }
    : false,
  preuve,
  allers,
  loadavg: loadavg(),
  erreurs,
  routes,
  viewTransitions: vt,
};
writeFileSync(opt.sortie, JSON.stringify(rapport, null, 1) + '\n');

const ligne = (nom, r) =>
  console.log(
    `${nom} : ${r.appels} appels, navigateur avant repli ${r.navigateurAvantRepli}, sauts ${r.sauts}, validé par le repli ${r.valideParRepli}, ready ${JSON.stringify(r.ready)}, avec animation ${r.appelsAvecAnimation}, finished ${JSON.stringify(r.finiMs)}`,
  );
console.log(opt.mode, preuve.executable, preuve.userAgent);
console.log(preuve.argumentsAffichage.join(' '), 'DISPLAY', preuve.display);
for (const [route, r] of Object.entries(routes)) {
  ligne(`${route} chargement`, r.chargement);
  ligne(`${route} première visite`, r.premiereVisite);
  ligne(`${route} history.go`, r.navigations);
  console.log(
    ' appels par navigation',
    JSON.stringify(r.navigations.appelsParNavigation),
  );
  console.log(' ordres', JSON.stringify(r.navigations.ordres));
  ligne(`${route} témoin positif`, r.temoinPositif);
}
for (const [nom, r] of Object.entries(vt)) {
  ligne(`/view-transitions ${nom}`, r);
  console.log(' ordres', JSON.stringify(r.ordres), r.pseudos.join(' ; '));
}
console.log('erreurs', erreurs.length);
