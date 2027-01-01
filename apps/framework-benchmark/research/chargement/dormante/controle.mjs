// Contrôles d'équivalence de la page dormante face à la référence. Sort avec le
// code 1 si un contrôle échoue. Après `preparer.mjs` :
//
//   node apps/framework-benchmark/research/chargement/dormante/controle.mjs
//
// `--variante dormante-repos` passe les mêmes contrôles sur la variante de D1,
// désignée « dormante » dans les libellés. Seul « aucun JS avant le geste » est
// alors omis : elle télécharge au repos, et `gestes.mjs` prouve que rien n'est
// évalué.
import { writeFileSync } from 'node:fs';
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

const { variante: DORMANTE } = parseArgs({
  options: { variante: { type: 'string', default: 'dormante' } },
}).values;
if (!DOSSIERS[DORMANTE]) throw new Error(`variante inconnue : ${DORMANTE}`);

const resultats = [];
const controler = (quoi, ok, detail = '') => {
  resultats.push({ quoi, ok: !!ok, detail });
  console.log(
    `${ok ? 'ok   ' : 'ÉCHEC'} ${quoi}${detail ? ` : ${detail}` : ''}`,
  );
};

const serveurs = {
  ref: await servir(DOSSIERS.ref),
  dormante: await servir(DOSSIERS[DORMANTE]),
};
const navigateur = await chromium.launch({ args: ARGUMENTS_CHROMIUM });

// Exécuté avant l'écouteur : note si l'application dormait encore à chaque geste.
// Dans `sessionStorage` : le témoin survit à un suivi de lien.
const temoinGestes = () => {
  for (const type of ['click', 'keydown'])
    addEventListener(
      type,
      (e) => {
        if (!e.isTrusted || location.protocol !== 'http:') return;
        const liste = JSON.parse(sessionStorage.getItem('gestes') ?? '[]');
        liste.push({
          type,
          dormante: !!document.getElementById('__CRAFT_TRANSFER__'),
        });
        sessionStorage.setItem('gestes', JSON.stringify(liste));
      },
      true,
    );
};

/**
 * DOM normalisé : sans `script`, `link`, commentaires ni `data-craft-hk`, textes
 * fusionnés, attributs triés. La seule différence admise est l'attribut `value`
 * des deux champs de `/herbier`, contrôlé à part.
 */
const releve = () => {
  const champs = ['gallery-name', 'gallery-invalid'];
  const attributs = (e) =>
    [...e.attributes]
      .filter(
        (a) =>
          a.name !== 'data-craft-hk' &&
          !(a.name === 'value' && champs.includes(e.id)),
      )
      .map((a) => ` ${a.name}=${JSON.stringify(a.value)}`)
      .sort()
      .join('');
  const ecrire = (n) => {
    if (n.nodeType === Node.TEXT_NODE) return n.data.replaceAll('<', '&lt;');
    if (n.nodeType !== Node.ELEMENT_NODE) return '';
    if (n.localName === 'script' || n.localName === 'link') return '';
    const nom = n.localName;
    return `<${nom}${attributs(n)}>${[...n.childNodes].map(ecrire).join('')}</${nom}>`;
  };
  const actif = document.activeElement;
  return {
    dom: `<html${attributs(document.documentElement)}>${ecrire(document.body)}`,
    titre: document.title,
    url: location.href.replace(location.origin, ''),
    focus: `${actif?.localName} ${actif?.getAttribute('data-craft-name') ?? ''} ${actif?.id ?? ''} ${actif?.textContent.slice(0, 30) ?? ''}`,
    elements: document.querySelectorAll('*:not(script):not(link)').length,
    champs: champs
      .map((id) => document.getElementById(id))
      .filter(Boolean)
      .map((e) => ({
        id: e.id,
        attribut: e.getAttribute('value'),
        propriete: e.value,
      })),
  };
};

const ecart = (a, b) => {
  if (a === b) return '';
  let i = 0;
  while (a[i] === b[i]) i++;
  return `caractère ${i} : « ${a.slice(i - 60, i + 80)} » / « ${b.slice(i - 60, i + 80)} »`;
};

function comparer(nom, route, ref, dormante) {
  for (const cle of ['dom', 'titre', 'url', 'focus', 'elements'])
    controler(
      `${nom} : ${cle} égal`,
      ref[cle] === dormante[cle],
      cle === 'dom'
        ? ecart(ref.dom, dormante.dom)
        : `${ref[cle]} / ${dormante[cle]}`,
    );
  if (route !== '/herbier') return;
  const lire = (r) => JSON.stringify(r.champs.map((c) => [c.id, c.attribut]));
  controler(
    `${nom} : attributs value attendus`,
    lire(ref) === '[["gallery-name",null],["gallery-invalid",null]]' &&
      lire(dormante) === '[["gallery-name",""],["gallery-invalid","x"]]',
    `${lire(ref)} / ${lire(dormante)}`,
  );
  controler(
    `${nom} : propriétés value égales`,
    JSON.stringify(ref.champs.map((c) => c.propriete)) ===
      JSON.stringify(dormante.champs.map((c) => c.propriete)),
    JSON.stringify(dormante.champs.map((c) => c.propriete)),
  );
}

async function ouvrir(variante, route, serveur = serveurs[variante]) {
  const contexte = await navigateur.newContext({
    viewport: { width: 1280, height: 720 },
  });
  await contexte.addInitScript(temoinGestes);
  // Le seul lien externe cliqué : une page de remplacement, sans réseau.
  await contexte.route('https://craft-ts.github.io/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<title>externe</title>ok' }),
  );
  const page = await contexte.newPage();
  const erreurs = ecouterErreurs(page);
  const scripts = [];
  page.on('request', (r) => {
    if (r.resourceType() === 'script' || r.url().endsWith('.js'))
      scripts.push(r.url());
  });
  await page.goto(serveur.url + route, { waitUntil: 'load' });
  await page.waitForSelector(ROUTES[route].present);
  await page.waitForTimeout(1200);
  return { contexte, page, erreurs, scripts };
}

// 1. Avant le clic, puis 600 ms après.
for (const [route, r] of Object.entries(ROUTES)) {
  const vus = {};
  for (const variante of ['ref', 'dormante']) {
    const { contexte, page, erreurs, scripts } = await ouvrir(variante, route);
    const nom = `${route} ${variante}`;
    if (variante === 'dormante' && DORMANTE === 'dormante')
      controler(
        `${nom} : aucun JS avant le geste`,
        scripts.length === 0,
        `${scripts.length}`,
      );
    await page.locator(r.bouton).scrollIntoViewIfNeeded();
    const avant = await page.evaluate(releve);
    await page.evaluate((bouton) => {
      document.querySelector(bouton).__marque = 1;
      document.querySelector('main').__marque = 1;
    }, r.bouton);
    await page.click(r.bouton);
    await page.waitForFunction(r.fini, null, { timeout: 5000 });
    await page.waitForTimeout(600);
    const apres = await page.evaluate(releve);
    const repris = await page.evaluate(
      (bouton) => [
        document.querySelector(bouton).__marque === 1,
        document.querySelector('main').__marque === 1,
      ],
      r.bouton,
    );
    controler(
      `${nom} : bouton et main repris, non recréés`,
      repris.every(Boolean),
      `${repris}`,
    );
    if (variante === 'dormante') {
      const d = await page.evaluate(() => window.__divergences);
      controler(
        `${nom} : aucune divergence d'hydratation`,
        Array.isArray(d) && d.length === 0,
        JSON.stringify(d),
      );
    }
    controler(
      `${nom} : aucune erreur de page`,
      erreurs.length === 0,
      erreurs.join(' | '),
    );
    vus[variante] = { avant, apres };
    await contexte.close();
  }
  comparer(`${route} avant le clic`, route, vus.ref.avant, vus.dormante.avant);
  comparer(
    `${route} 600 ms après le clic`,
    route,
    vus.ref.apres,
    vus.dormante.apres,
  );
}

// 2. Contrôle négatif : un texte rendu changé doit donner une divergence.
for (const [route, texte] of [
  ['/counter', 'State, methods, and a timed event source.'],
  ['/herbier', 'The components the examples are built with.'],
]) {
  const page0 = serveurs.dormante.fichiers
    .get(`${route}/index.html`)
    .toString();
  controler(
    `${route} négatif : texte présent dans la page`,
    page0.includes(texte),
  );
  const serveur = await servir(DOSSIERS[DORMANTE], {
    pages: {},
  });
  serveur.fichiers.set(
    `${route}/index.html`,
    Buffer.from(page0.replace(texte, () => `${texte} (modifié)`)),
  );
  const { contexte, page } = await ouvrir('dormante', route, serveur);
  await page.click(ROUTES[route].bouton);
  const d = await page
    .waitForFunction(
      () => window.__divergences?.length && window.__divergences,
      null,
      { timeout: 5000 },
    )
    .then((h) => h.jsonValue())
    .catch(() => []);
  controler(
    `${route} négatif : divergence détectée`,
    d.length > 0,
    d.join(' | ').slice(0, 200),
  );
  await contexte.close();
  serveur.fermer();
}

// Un réveil qui ne peut pas charger l'application doit se voir.
{
  const serveur = await servir(DOSSIERS[DORMANTE]);
  for (const nom of serveur.fichiers.keys())
    if (/^\/assets\/reveil-.*\.js$/.test(nom)) serveur.fichiers.delete(nom);
  const { contexte, page, erreurs } = await ouvrir(
    'dormante',
    '/counter',
    serveur,
  );
  await page.click(ROUTES['/counter'].bouton);
  await page.waitForTimeout(1500);
  controler(
    'échec de l’import : erreur de page visible',
    serveur.manquants.length > 0 && erreurs.length > 0,
    erreurs.join(' | ').slice(0, 200),
  );
  await contexte.close();
  serveur.fermer();
}

// 3. Gestes : même état final, et l'attendu vérifié sur chaque variante.
const valeur = `document.querySelector('[data-testid=counter-value]').textContent.trim()`;
const GESTES = [
  {
    nom: 'trois clics rapides sur +1',
    route: '/counter',
    faire: async (p) => {
      const b = await p.locator(ROUTES['/counter'].bouton).boundingBox();
      for (let i = 0; i < 3; i++)
        await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    },
    attendu: `${valeur} === '3'`,
  },
  {
    nom: 'Entrée au clavier sur +1',
    route: '/counter',
    faire: async (p) => {
      await p.evaluate(
        (s) => document.querySelector(s).focus(),
        ROUTES['/counter'].bouton,
      );
      await p.keyboard.press('Enter');
    },
    attendu: `${valeur} === '1'`,
  },
  {
    nom: 'clic sur le bouton de navigation',
    route: '/counter',
    faire: (p) => p.click('[data-testid=nav-toggle]'),
    attendu: `document.querySelectorAll('*:not(script):not(link)').length === 132`,
  },
  {
    nom: 'flèche bas sur le bouton de navigation',
    route: '/counter',
    faire: async (p) => {
      await p.evaluate(() =>
        document.querySelector('[data-testid=nav-toggle]').focus(),
      );
      await p.keyboard.press('ArrowDown');
    },
    attendu: `document.activeElement?.localName === 'a'`,
  },
  {
    nom: 'onglet « Query »',
    route: '/herbier',
    faire: (p) => p.click('#gallery-tab-b'),
    attendu: `document.querySelector('#gallery-tab-b').getAttribute('aria-selected') === 'true'`,
  },
  {
    nom: 'bascule clair/sombre',
    route: '/herbier',
    faire: (p) => p.click('[aria-label="Toggle light and dark"]'),
    attendu: `document.documentElement.hasAttribute('data-mode')`,
  },
  {
    nom: "lien d'évitement (Tab puis Entrée)",
    route: '/counter',
    faire: async (p) => {
      await p.keyboard.press('Tab');
      await p.keyboard.press('Enter');
    },
    attendu: `location.hash === '#main'`,
  },
  {
    // `target="_blank"` : l'écouteur laisse passer, un onglet s'ouvre.
    nom: 'lien externe a[target]',
    route: '/counter',
    faire: (p) => p.click('[data-craft-name="docs"]'),
    attendu: (p) => p.context().pages().length === 2,
  },
];
const gestes = [];
for (const g of GESTES) {
  const vus = {};
  for (const variante of ['ref', 'dormante']) {
    const { contexte, page, erreurs } = await ouvrir(variante, g.route);
    const nom = `${g.nom} (${variante})`;
    try {
      // Le témoin des gestes est lu avant une éventuelle navigation externe.
      await g.faire(page);
      await page.waitForTimeout(1500);
      const atteint =
        typeof g.attendu === 'function'
          ? g.attendu(page)
          : await page.evaluate(g.attendu);
      controler(`${nom} : état attendu`, atteint);
      vus[variante] = await page.evaluate(releve);
      const d = await page.evaluate(() => window.__divergences ?? []);
      controler(
        `${nom} : ni divergence ni erreur`,
        d.length === 0 && erreurs.length === 0,
        [...d, ...erreurs].join(' | '),
      );
      if (variante === 'dormante')
        gestes.push({
          geste: g.nom,
          evenements: await page.evaluate(() =>
            JSON.parse(sessionStorage.getItem('gestes') ?? '[]'),
          ),
        });
    } catch (e) {
      controler(`${nom} : geste exécuté`, false, e.message.slice(0, 200));
    }
    await contexte.close();
  }
  if (vus.ref && vus.dormante) comparer(g.nom, g.route, vus.ref, vus.dormante);
}
console.log(JSON.stringify(gestes));

for (const [nom, s] of Object.entries(serveurs))
  controler(
    `${nom} : aucun 404`,
    s.manquants.length === 0,
    s.manquants.join(' '),
  );

await navigateur.close();
for (const s of Object.values(serveurs)) s.fermer();
const echecs = resultats.filter((r) => !r.ok).length;
writeFileSync(
  join(
    RACINE,
    DORMANTE === 'dormante'
      ? 'tmp/chargement/c2-controle.json'
      : `tmp/chargement/d1-controle-${DORMANTE}.json`,
  ),
  JSON.stringify(
    { date: new Date().toISOString(), echecs, resultats, gestes },
    null,
    2,
  ),
);
console.log(`${resultats.length} contrôles, ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
