// Sonde P1 : construire les variantes de la page « Commandes » de E1. Une
// variante est un couple (racine de bibliothèques, états de la page). `prod`,
// `sansveille` et `fusion` prennent des sources corrigées ; `nus` reçoit l'état
// nu de P0. Le source de la page est le même partout. Rien ne s'écrit hors de
// `tmp/etat-prod/` : les constructions de P0 écrivent sous `tmp/plancher/`,
// elles sont donc recopiées ici et non importées.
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
import { remplacer } from '../plancher/commun.mjs';

export { remplacer };

export const here = dirname(fileURLToPath(import.meta.url));
export const tmp = join(repo, 'tmp/etat-prod');
/** Jamais le `libs/` de cette branche : la copie de P0, ou une copie corrigée. */
export const RACINES = {
  main: join(repo, 'tmp/plancher/racines/main'),
  prod: join(tmp, 'racines/prod'),
  sansveille: join(tmp, 'racines/sansveille'),
  fusion: join(tmp, 'racines/fusion'),
};
const ESPACE = process.env.ESPACE || String(process.pid);
const e1 = join(here, '../enregistrement/e1');
const p0 = join(here, '../plancher');
const solidCoeur = join(here, '../coeur/solid');

export const VARIANTES = {
  main: { racine: 'main', nu: false },
  temoin: { racine: 'main', nu: false },
  nus: { racine: 'main', nu: true },
  prod: { racine: 'prod', nu: false },
  sansveille: { racine: 'sansveille', nu: false },
  fusion: { racine: 'fusion', nu: false },
};

const ENTREES = {
  '@craft-ts/core': 'core/src/index.ts',
  '@craft-ts/core/internal': 'core/src/internal.ts',
  '@craft-ts/core/testing': 'core/src/testing.ts',
  '@craft-ts/core/devtools': 'core/src/devtools.ts',
  '@craft-ts/component': 'component/src/index.ts',
  '@craft-ts/style': 'style/src/index.ts',
};

async function construire(label, root, plugins, minify, racine) {
  const outDir = join(tmp, 'dist', ESPACE, label);
  const modules = [];
  const releve = {
    name: 'releve-des-modules',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle))
        if (file.type === 'chunk') modules.push(...file.moduleIds);
    },
  };
  await build({
    configFile: false,
    root,
    logLevel: 'error',
    plugins: [productionOnly(), ...plugins, releve],
    build: { outDir, emptyOutDir: true, minify },
  });
  const interdit = modules.find((id) => id.startsWith(join(repo, 'libs/')));
  if (interdit) throw new Error(`Source de la branche : ${interdit}`);
  // Un module d'une autre racine donnerait deux cœurs dans un même paquet.
  const etranger = modules.find(
    (id) =>
      id.includes('/racines/') && !(racine && id.startsWith(join(racine, '/'))),
  );
  if (etranger) throw new Error(`Module d'une autre racine : ${etranger}`);
  let octets = 0;
  for (const nom of await readdir(outDir, { recursive: true }))
    if (nom.endsWith('.js')) octets += (await stat(join(outDir, nom))).size;
  return { ...(await servir(label, root, outDir)), octets, modules };
}

/**
 * La page de E1. `changer` : sa source ; `changerNu` : l'état nu (témoins
 * négatifs).
 */
export async function construirePage(
  nom,
  {
    label = nom,
    plugins = [],
    minify = 'oxc',
    changer = (source) => source,
    changerNu = (source) => source,
  } = {},
) {
  const { racine: cle, nu } = VARIANTES[nom];
  const racine = RACINES[cle];
  if (!existsSync(join(racine, 'libs/core/src/index.ts')))
    throw new Error(`Racine absente : ${racine} (voir README.md)`);
  const root = join(tmp, 'pages', ESPACE, label);
  await mkdir(root, { recursive: true });
  await copyFile(join(e1, 'page/index.html.txt'), join(root, 'index.html'));
  const ecrire = async (fichier, source, changement) => {
    const texte = await readFile(source, 'utf8');
    await writeFile(join(root, fichier), changement(texte));
  };
  await ecrire('main.ts', join(e1, 'page/main.ts.txt'), changer);
  if (nu) await ecrire('etat-nu.ts', join(p0, 'etat-nu.ts.txt'), changerNu);
  // À la place des alias : la page seule reçoit les modules de remplacement.
  const page = join(root, 'main.ts');
  const aiguillage = {
    name: 'aiguillage-de-la-page',
    enforce: 'pre',
    resolveId(id, importeur) {
      if (!id.startsWith('@craft-ts/')) return null;
      if (nu && id === '@craft-ts/core' && importeur?.split('?')[0] === page)
        return join(root, 'etat-nu.ts');
      if (!ENTREES[id]) throw new Error(`Entrée inconnue : ${id}`);
      return join(racine, 'libs', ENTREES[id]);
    },
  };
  return construire(label, root, [aiguillage, ...plugins], minify, racine);
}

/** La jumelle Solid de C0, avec les modules installés pour elle. */
export async function construireSolid(label = 'solid') {
  const modules = join(repo, 'tmp/coeur/solid/node_modules');
  if (!existsSync(join(modules, 'solid-js')))
    throw new Error('solid-js manque : voir coeur/README.md.');
  const solidRoot = join(tmp, 'solid');
  const root = join(solidRoot, 'pages', ESPACE, label);
  await mkdir(root, { recursive: true });
  if (!existsSync(join(solidRoot, 'node_modules')))
    await symlink(modules, join(solidRoot, 'node_modules'));
  await copyFile(join(solidCoeur, 'index.html.txt'), join(root, 'index.html'));
  await copyFile(join(solidCoeur, 'main.tsx.txt'), join(root, 'main.tsx'));
  const requireBanc = createRequire(
    join(repo, 'apps/framework-benchmark/package.json'),
  );
  const greffon = await import(
    pathToFileURL(requireBanc.resolve('vite-plugin-solid')).href
  );
  const solid = greffon.default.default ?? greffon.default;
  return construire(label, root, [solid()], 'oxc');
}

export function construireVariante(nom) {
  if (nom === 'solid') return construireSolid();
  if (!(nom in VARIANTES)) throw new Error(`Variante inconnue : ${nom}`);
  return construirePage(nom);
}
