// Sonde S0 : ce que le banc, la vérification de la page et la mesure partagent.
// Une variante est un dossier de bibliothèques `tmp/etat/racines/<nom>/` (les
// sources de `main`, avec ou sans correctif). Rien ne s'écrit hors de
// `tmp/etat/` : la sonde C0 construit sous `tmp/coeur/`, d'où ce module.
import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';
import { productionOnly } from '../../production-only.mjs';
import { repo, servir } from '../coeur/commun.mjs';

export const here = dirname(fileURLToPath(import.meta.url));
export const tmp = join(repo, 'tmp/etat');
const ESPACE = process.env.ESPACE || String(process.pid);
const pageE1 = join(here, '../enregistrement/e1/page');
const solidCoeur = join(here, '../coeur/solid');

/** `temoin` est une seconde construction de `main`. */
export function racine(nom) {
  const dossier = join(tmp, 'racines', nom === 'temoin' ? 'main' : nom);
  if (!existsSync(join(dossier, 'libs/core/src/index.ts')))
    throw new Error(`Racine de mesure absente : ${dossier}`);
  return dossier;
}

export function alias(dossier) {
  const lib = (path) => join(dossier, 'libs', path);
  return {
    '@craft-ts/core/testing': lib('core/src/testing.ts'),
    '@craft-ts/core/devtools': lib('core/src/devtools.ts'),
    '@craft-ts/core/internal': lib('core/src/internal.ts'),
    '@craft-ts/core': lib('core/src/index.ts'),
    '@craft-ts/component': lib('component/src/index.ts'),
    '@craft-ts/style': lib('style/src/index.ts'),
  };
}

export const pageRootDe = async (label) => {
  const pageRoot = join(tmp, 'pages', ESPACE, label);
  await mkdir(pageRoot, { recursive: true });
  return pageRoot;
};

async function octetsDuScript(dossier) {
  let total = 0;
  for (const nom of await readdir(dossier, { recursive: true }))
    if (nom.endsWith('.js')) total += (await stat(join(dossier, nom))).size;
  return total;
}

export async function construire(label, root, options) {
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

/** La page « Commandes » de E1 sur la racine `nom`. `changer` : sa source. */
export async function construirePage(
  nom,
  { label = nom, plugins = [], minify = 'oxc', changer } = {},
) {
  const pageRoot = await pageRootDe(label);
  await copyFile(join(pageE1, 'index.html.txt'), join(pageRoot, 'index.html'));
  const source = await readFile(join(pageE1, 'main.ts.txt'), 'utf8');
  await writeFile(
    join(pageRoot, 'main.ts'),
    changer ? changer(source) : source,
  );
  return construire(label, pageRoot, {
    minify,
    plugins: [productionOnly(), ...plugins],
    resolve: { alias: alias(racine(nom)) },
  });
}

/** La jumelle Solid de la sonde C0, avec les modules installés pour elle. */
export async function construireSolid(label = 'solid') {
  const modules = join(repo, 'tmp/coeur/solid/node_modules');
  if (!existsSync(join(modules, 'solid-js')))
    throw new Error(
      'solid-js manque sous tmp/coeur/solid : voir coeur/README.md.',
    );
  const solidRoot = join(tmp, 'solid');
  const pageRoot = join(solidRoot, 'pages', ESPACE, label);
  await mkdir(pageRoot, { recursive: true });
  if (!existsSync(join(solidRoot, 'node_modules')))
    await symlink(modules, join(solidRoot, 'node_modules'));
  await copyFile(
    join(solidCoeur, 'index.html.txt'),
    join(pageRoot, 'index.html'),
  );
  await copyFile(join(solidCoeur, 'main.tsx.txt'), join(pageRoot, 'main.tsx'));
  const requireBanc = createRequire(
    join(repo, 'apps/framework-benchmark/package.json'),
  );
  const greffon = await import(
    pathToFileURL(requireBanc.resolve('vite-plugin-solid')).href
  );
  const solid = greffon.default.default ?? greffon.default;
  return construire(label, pageRoot, {
    minify: 'oxc',
    plugins: [productionOnly(), solid()],
  });
}

export const construireVariante = (nom) =>
  nom === 'solid' ? construireSolid(nom) : construirePage(nom);

// --- Comptes ---------------------------------------------------------------

const C = 'libs/core/src/lib/';
const R = 'libs/component/src/lib/render/interpreter/';
/** `[nom, fichier, motif, place, condition]`, comme dans `coeur/retraits.mjs`. */
const POINTS = [
  ['etats', `${C}state.ts`, `  const extraProviders = scopeProviders;`],
  ['methodes', `${C}craft-method.ts`, `  assertInCraftContext(craftMethod);`],
  [
    'entrees_registre',
    `${C}craft-primitive-registry.ts`,
    `    const occurrence = (this.occurrences.get(base) ?? 0) + 1;`,
  ],
  [
    'normalisations_adresse',
    `${C}craft-primitive-registry.ts`,
    `export function ɵnormalizePrimitiveAddress(address: string): string {\n`,
    'apres',
  ],
  [
    'methodes_rejeu',
    `${C}craft-method-replay-registry.ts`,
    `    this.methods.set(address, method);`,
  ],
  [
    'injecteurs',
    `${C}host/craft-injector.ts`,
    `    this.declarations = declarations;\n    this.parent = parent;`,
  ],
  [
    'injecteurs_etiquetes',
    `${C}craft-service/service-runtime.ts`,
    `  let parentDestroyRef: DestroyRef | null = null;\n  try {`,
  ],
  [
    'onDestroy_destroyRef',
    `${C}host/craft-compat.ts`,
    `    state.callbacks.push(callback);`,
  ],
  [
    'onDestroy_injecteur',
    `${C}host/craft-injector.ts`,
    `  ɵonDestroy(callback: () => void): void {\n`,
    'apres',
  ],
  ['effets_crees', `${C}host/craft-signal.ts`, `  const stop = effect(() => {`],
  [
    'effets_arretes',
    `${C}host/craft-signal.ts`,
    `    stopped = true;\n    stop();`,
    'avant',
    '!stopped',
  ],
  [
    'lecteurs_instantane',
    `${C}take-app-snapshot.ts`,
    `    const id = this.nextReaderId++;`,
  ],
  [
    'recherches_enveloppe',
    `${C}fn-wrapper.ts`,
    `  const wrappers =\n    inject(FN_WRAPPER`,
  ],
  [
    'generateurs_pilotes',
    `${C}craft-generator-runtime.ts`,
    `  const injector = injectorInput;`,
  ],
  [
    'composants',
    `${R}component-rendered-node.ts`,
    `    this.component = component;\n    this.context = context;`,
  ],
  ['facades', `${C}reactive-read.ts`, `  let facade: unknown;`],
];

/**
 * Le greffon des comptes. Un correctif peut déplacer un motif : le point est
 * alors rendu « absent », jamais 0. `absents` se remplit à la construction.
 */
export function compteur(absents) {
  const vus = new Set();
  return {
    name: 'comptes-etat',
    enforce: 'pre',
    transform(code, id) {
      const fichier = id.split('?')[0];
      let sortie = code;
      let touche = false;
      for (const [nom, f, motif, place = 'avant', condition] of POINTS) {
        if (!fichier.endsWith(`/${f}`)) continue;
        if (sortie.split(motif).length !== 2) continue;
        const ligne = `((globalThis as any).__c ??= {}).${nom} = ((globalThis as any).__c.${nom} ?? 0) + 1;\n`;
        const ajout = condition ? `if (${condition}) ${ligne}` : ligne;
        sortie = sortie.replace(motif, () =>
          place === 'apres' ? motif + ajout : ajout + motif,
        );
        vus.add(nom);
        touche = true;
      }
      return touche ? { code: sortie, map: null } : null;
    },
    buildEnd() {
      for (const [nom] of POINTS) if (!vus.has(nom)) absents.add(nom);
    },
  };
}

/** Les primitives du langage, enveloppées avant le moteur. */
export function compterLeLangage() {
  const c = (globalThis.__c ??= {});
  const noter = (cle) => {
    c[cle] = (c[cle] ?? 0) + 1;
  };
  for (const nom of ['Proxy', 'Map', 'Set', 'WeakMap'])
    globalThis[nom] = new Proxy(globalThis[nom], {
      construct(cible, args, nouveau) {
        noter(`new ${nom}`);
        return Reflect.construct(cible, args, nouveau);
      },
    });
  for (const nom of ['defineProperty', 'defineProperties', 'assign']) {
    const original = Object[nom];
    Object[nom] = (...args) => {
      noter(`Object.${nom}`);
      return original(...args);
    };
  }
}

export const NOMS_DU_LANGAGE = [
  'new Proxy',
  'new Map',
  'new Set',
  'new WeakMap',
  'Object.defineProperty',
  'Object.defineProperties',
  'Object.assign',
];
export const NOMS_DU_MOTEUR = POINTS.map(([nom]) => nom);
