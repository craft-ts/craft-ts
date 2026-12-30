// Sonde C0 : ce que la vérification du DOM, la mesure, le profil et les retraits
// partagent. Construire une variante de la page « Commandes », la servir,
// préparer la page, la parcourir, la chronométrer.
//
// Rien ne s'écrit hors de `tmp/coeur/` : les pages sous `pages/<ESPACE>/`, les
// constructions sous `dist/<ESPACE>/`. `ESPACE` vient de l'environnement, sinon
// du numéro de processus, pour que deux scripts lancés ensemble ne se vident pas
// leurs dossiers.
import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, preview } from 'vite';
import { productionOnly, requireProduction } from '../../production-only.mjs';
import { commandes } from '../enregistrement/e1/commun.mjs';

requireProduction();

export const here = dirname(fileURLToPath(import.meta.url));
export const repo = resolve(here, '../../../..');
export const tmp = join(repo, 'tmp/coeur');
/** Le moteur mesuré : les sources de `main` avec la PR 270. */
export const RETENU = { racine: 'tmp/coeur/racines/main' };

const ESPACE = process.env.ESPACE || String(process.pid);
const pageE1 = join(here, '../enregistrement/e1/page');
const serveurs = [];

export async function servir(label, root, outDir) {
  const serveur = await preview({
    configFile: false,
    root,
    logLevel: 'error',
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0 },
  });
  serveurs.push(serveur);
  return {
    label,
    url: `http://127.0.0.1:${serveur.httpServer.address().port}/`,
  };
}

export async function fermer() {
  for (const serveur of serveurs.splice(0))
    await new Promise((done) => serveur.httpServer.close(done));
}

/** Octets du JavaScript construit (non compressé). */
async function octetsDuScript(dossier) {
  let total = 0;
  for (const nom of await readdir(dossier, { recursive: true }))
    if (nom.endsWith('.js')) total += (await stat(join(dossier, nom))).size;
  return total;
}

/** Construit la page préparée sous `root`, puis la sert. */
async function construire(label, root, options) {
  const outDir = join(tmp, 'dist', ESPACE, label);
  await build({
    configFile: false,
    root,
    logLevel: 'error',
    ...options,
    build: { outDir, emptyOutDir: true, minify: options.minify },
  });
  return {
    ...(await servir(label, root, outDir)),
    octets: await octetsDuScript(outDir),
  };
}

/**
 * La page CraftTS. `page` : la source de `main.ts`, en texte ou en chemin ; par
 * défaut celle de E1, sans changement. `root` : la racine des bibliothèques.
 */
export async function construireCraft(
  label,
  { plugins = [], page, minify = 'oxc', root = join(repo, RETENU.racine) } = {},
) {
  const pageRoot = join(tmp, 'pages', ESPACE, label);
  await mkdir(pageRoot, { recursive: true });
  await copyFile(join(pageE1, 'index.html.txt'), join(pageRoot, 'index.html'));
  const cible = join(pageRoot, 'main.ts');
  if (page?.includes('\n')) await writeFile(cible, page);
  else await copyFile(page ?? join(pageE1, 'main.ts.txt'), cible);
  const lib = (path) => join(resolve(repo, root), 'libs', path);
  return construire(label, pageRoot, {
    minify,
    plugins: [productionOnly(), ...plugins],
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
  });
}

/** Remplace `avant`, qui doit figurer une fois et une seule. */
function remplacer(source, avant, apres) {
  const parts = source.split(avant);
  if (parts.length !== 2)
    throw new Error(
      `Motif trouvé ${parts.length - 1} fois au lieu d'une : ${avant}`,
    );
  return parts.join(apres);
}

const ARTICLES_FOR =
  '<For each={brouillon.articles()}>{(article) => <LigneArticle article={article} />}</For>';
/** La clé est la position, et un autre article remet la ligne à neuf : le sens de CraftTS. */
const ARTICLES_POSITION =
  '<Index each={brouillon.articles()}>{(article) => <Show when={article()} keyed>{(a) => <LigneArticle article={a} />}</Show>}</Index>';

/**
 * La jumelle Solid. `position` : la jumelle de contrôle `solid-position`.
 * `remplacements` : des couples `[avant, après]` (témoin de sensibilité). Rend
 * aussi `modules`, les modules que le paquet contient.
 */
export async function construireSolid(
  label,
  { position = false, minify = 'oxc', remplacements = [] } = {},
) {
  const solidRoot = join(tmp, 'solid');
  const source = join(here, 'solid');
  const voulu = JSON.parse(
    await readFile(join(source, 'package.json.txt'), 'utf8'),
  ).dependencies;
  for (const [nom, version] of Object.entries(voulu)) {
    const manifeste = join(solidRoot, 'node_modules', nom, 'package.json');
    if (
      !existsSync(manifeste) ||
      JSON.parse(await readFile(manifeste, 'utf8')).version !== version
    )
      throw new Error(
        `${nom}@${version} manque sous tmp/coeur/solid. Lancer :\n` +
          '  mkdir -p tmp/coeur/solid && cp apps/framework-benchmark/research/coeur/solid/package.json.txt tmp/coeur/solid/package.json\n' +
          '  (cd tmp/coeur/solid && npm install --ignore-scripts)',
      );
  }
  const pageRoot = join(solidRoot, 'pages', ESPACE, label);
  await mkdir(pageRoot, { recursive: true });
  await copyFile(join(source, 'index.html.txt'), join(pageRoot, 'index.html'));
  let page = await readFile(join(source, 'main.tsx.txt'), 'utf8');
  if (position) {
    page = remplacer(page, ARTICLES_FOR, ARTICLES_POSITION);
    page = remplacer(
      page,
      'For, Show, useContext',
      'For, Index, Show, useContext',
    );
  }
  for (const [avant, apres] of remplacements)
    page = remplacer(page, avant, apres);
  await writeFile(join(pageRoot, 'main.tsx'), page);
  // Le greffon du banc ; sans option `include`, qui exclurait le JSX du routeur.
  const requireBanc = createRequire(
    join(repo, 'apps/framework-benchmark/package.json'),
  );
  const greffon = await import(
    pathToFileURL(requireBanc.resolve('vite-plugin-solid')).href
  );
  const solid = greffon.default.default ?? greffon.default;
  const modules = [];
  const releve = {
    name: 'releve-des-modules',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle))
        if (file.type === 'chunk') modules.push(...file.moduleIds);
    },
  };
  const variante = await construire(label, pageRoot, {
    minify,
    plugins: [productionOnly(), solid(), releve],
  });
  return { ...variante, modules };
}

async function importerVoisin(fichier, nom) {
  if (!existsSync(join(here, fichier)))
    throw new Error(
      `La variante « ${nom} » demande ${fichier}, qui n'existe pas encore.`,
    );
  return import(pathToFileURL(join(here, fichier)).href);
}

/**
 * Une variante par son nom :
 * - `main`, `temoin` : deux constructions du même moteur ;
 * - `solid`, `solid-position` : la jumelle et sa jumelle de contrôle ;
 * - `page-<nom>` : une autre source de page, `sourceDe` de `variantes-page.mjs` ;
 * - tout autre nom (`borne`, `borne-stricte`, `sans-<nom>`...) : un greffon Vite,
 *   `greffonDe` de `retraits.mjs`.
 */
export async function construireVariante(nom, options = {}) {
  if (nom === 'main' || nom === 'temoin') return construireCraft(nom, options);
  if (nom === 'solid') return construireSolid(nom, options);
  if (nom === 'solid-position')
    return construireSolid(nom, { ...options, position: true });
  if (nom.startsWith('page-')) {
    const { sourceDe } = await importerVoisin('variantes-page.mjs', nom);
    return construireCraft(nom, { ...options, page: await sourceDe(nom) });
  }
  const { greffonDe } = await importerVoisin('retraits.mjs', nom);
  return construireCraft(nom, {
    ...options,
    plugins: [await greffonDe(nom), ...(options.plugins ?? [])].flat(),
  });
}

/** Dans la page, avant l'application. La même pour les deux moteurs. */
export function preparer({ jeux, n }) {
  window.fetch = async (input) => {
    const url = new URL(
      input instanceof Request ? input.url : input,
      location.href,
    );
    return new Response(jeux[url.searchParams.get('etat')], {
      headers: { 'content-type': 'application/json' },
    });
  };
  window.__quand = (pret, agir = () => undefined) =>
    new Promise((done) => {
      const observer = new MutationObserver(() => finir());
      const finir = () => {
        if (!pret()) return false;
        observer.disconnect();
        // La mise en page forcée est comprise dans le temps.
        const hauteur = document.body.offsetHeight;
        done(performance.now() + hauteur * 0);
        return true;
      };
      observer.observe(document, { childList: true, subtree: true });
      agir();
      finir();
    });
  window.__liste = window.__quand(
    () => document.getElementsByClassName('ligne').length === n,
  );
  // L'instantané de E1 : attributs triés, repères `data-craft-*` et
  // commentaires ignorés, valeur du champ.
  window.__dom = () => {
    const walk = (node) => {
      if (node.nodeType === 3) return node.data;
      if (node.nodeType !== 1) return '';
      const attributs = [...node.attributes]
        .filter((a) => !a.name.startsWith('data-craft-'))
        .map((a) => ` ${a.name}="${a.value}"`)
        .sort()
        .join('');
      const valeur =
        node.localName === 'input' ? ` .value="${node.value}"` : '';
      return `<${node.localName}${attributs}${valeur}>${[...node.childNodes].map(walk).join('')}</${node.localName}>`;
    };
    return walk(document.getElementById('mount'));
  };
}

/** L'argument de `preparer`. `n` à 0 : la petite page, 4 lignes au départ. */
export const args = (n) => ({
  jeux: {
    ouvertes: JSON.stringify(commandes('ouvertes', n)),
    closes: JSON.stringify(commandes('closes', n)),
  },
  n: n || 4,
});

/** Un contexte neuf, la page préparée. Toute erreur est gardée dans `erreurs`. */
export async function nouvellePage(browser, n) {
  const contexte = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await contexte.newPage();
  page.setDefaultTimeout(20_000);
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.stack ?? e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') erreurs.push(m.text());
  });
  await page.addInitScript(preparer, args(n));
  return { contexte, page, erreurs };
}

export const adresse = (variante, n) => `${variante.url}${n ? `?n=${n}` : ''}`;

export const exigerSansErreur = (variante, erreurs) => {
  if (erreurs.length) throw new Error(`${variante.label} : ${erreurs[0]}`);
};

/** Ouvre la variante et attend la liste. */
export async function ouvrir(browser, variante, n) {
  const ouverte = await nouvellePage(browser, n);
  await ouverte.page.goto(adresse(variante, n));
  await ouverte.page.evaluate(() => window.__liste);
  exigerSansErreur(variante, ouverte.erreurs);
  return ouverte;
}

const ligne = (i, bouton) => (p) =>
  p.click(`.ligne:nth-child(${i}) button:nth-of-type(${bouton})`);
const clic = (selecteur) => (p) => p.click(selecteur);
const article = (i) => clic(`.brouillon li:nth-child(${i}) button`);

/** Les gestes, après la lecture de départ : 21 lectures en tout. */
export const PARCOURS = [
  ['+ ligne 1', ligne(1, 2)],
  ['+ encore', ligne(1, 2)],
  ['- ligne 2', ligne(2, 1)],
  ['détails 1', ligne(1, 3)],
  ['+ détails ouverts', ligne(1, 2)],
  ['expédier 3', ligne(3, 4)],
  ['closes', clic('.filtres button:nth-child(2)')],
  ['+ closes', ligne(2, 2)],
  ['ouvertes', clic('.filtres button:nth-child(1)')],
  ['brouillon', clic('nav button:nth-child(2)')],
  ['ajouter', clic('.brouillon > button:nth-last-child(2)')],
  ['retirer', clic('.brouillon > button:last-child')],
  ['vu 1', article(1)],
  ['vu 2', article(2)],
  [
    'saisie A',
    async (p) => {
      await p.focus('input');
      await p.keyboard.press('End');
      await p.keyboard.type('A');
    },
  ],
  ['saisie refusée', (p) => p.keyboard.type('z')],
  ['saisie longue', (p) => p.keyboard.type('BCDEF')],
  ['retour', clic('nav button:nth-child(1)')],
  ['précédent', (p) => p.goBack()],
  ['suivant', (p) => p.goForward()],
];

/** Deux images, puis le même DOM deux fois de suite. */
export async function domStable(page) {
  return page.evaluate(async () => {
    const images = () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
    await images();
    let avant = window.__dom();
    for (let essai = 0; essai < 100; essai++) {
      await images();
      const apres = window.__dom();
      if (apres === avant) return apres;
      avant = apres;
    }
    throw new Error('Le DOM ne se stabilise pas.');
  });
}

/** Rend `[[nom, dom], ...]`, la lecture de départ comprise. */
export async function parcours(browser, variante, n = 0, gestes = PARCOURS) {
  const { contexte, page, erreurs } = await ouvrir(browser, variante, n);
  try {
    const doms = [['départ', await domStable(page)]];
    for (const [nom, geste] of gestes) {
      await geste(page);
      doms.push([nom, await domStable(page)]);
      exigerSansErreur(variante, erreurs);
    }
    return doms;
  } finally {
    await contexte.close();
  }
}

/**
 * Un chargement : démarrage (fin de la réponse du script jusqu'aux `n` lignes),
 * aller (clic jusqu'aux `n` articles), retour (clic jusqu'aux `n` lignes), comme
 * `registre-pr.mjs`. `lire` : le DOM aux trois moments, hors des temps.
 */
export async function mesurer(
  browser,
  variante,
  n = 200,
  { lire = false } = {},
) {
  const { contexte, page, erreurs } = await ouvrir(browser, variante, n);
  try {
    const releve = await page.evaluate(
      async ({ n, lire }) => {
        const lignes = n || 4;
        const affichee = await window.__liste;
        const script = performance
          .getEntriesByType('resource')
          .find((entry) => entry.name.endsWith('.js'));
        const peint = () =>
          new Promise((done) =>
            requestAnimationFrame(() => setTimeout(done, 50)),
          );
        const doms = {};
        const noter = async (moment) => {
          if (!lire) return;
          await peint();
          doms[moment] = window.__dom();
        };
        const duree = async (pret, agir) => {
          await peint();
          const debut = performance.now();
          return (await window.__quand(pret, agir)) - debut;
        };
        const bouton = (rang) => () =>
          document.querySelector(`nav button:nth-child(${rang})`).click();
        const demarrage = affichee - script.responseEnd;
        await noter('demarrage');
        const aller = await duree(
          () => document.querySelectorAll('.brouillon li').length === (n || 3),
          bouton(2),
        );
        await noter('aller');
        const retour = await duree(
          () =>
            !document.querySelector('.brouillon') &&
            document.getElementsByClassName('ligne').length === lignes,
          bouton(1),
        );
        await noter('retour');
        return { demarrage, aller, retour, ...(lire ? { doms } : {}) };
      },
      { n, lire },
    );
    exigerSansErreur(variante, erreurs);
    return releve;
  } finally {
    await contexte.close();
  }
}

export function mediane(valeurs) {
  const triees = [...valeurs].sort((a, b) => a - b);
  const milieu = triees.length >> 1;
  return triees.length % 2
    ? triees[milieu]
    : (triees[milieu - 1] + triees[milieu]) / 2;
}
