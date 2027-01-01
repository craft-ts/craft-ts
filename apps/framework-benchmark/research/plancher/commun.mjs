// Sonde P0 : construire les six variantes de la page « Commandes ». Une variante
// est un couple (rendu, états). Le source de la page est le même partout : seuls
// changent les modules que ses deux imports reçoivent. Rien ne s'écrit hors de
// `tmp/plancher/`.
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
export const tmp = join(repo, 'tmp/plancher');
/** Les sources du `main` du jour, jamais le `libs/` de cette branche. */
export const RACINE = join(tmp, 'racines/main');
const ESPACE = process.env.ESPACE || String(process.pid);
const e1 = join(here, '../enregistrement/e1');
const solidCoeur = join(here, '../coeur/solid');

export const VARIANTES = {
  main: { rapide: false, nu: false },
  temoin: { rapide: false, nu: false },
  rapide: { rapide: true, nu: false },
  nus: { rapide: false, nu: true },
  plancher: { rapide: true, nu: true },
};

const ENTREES = {
  '@craft-ts/core': 'core/src/index.ts',
  '@craft-ts/core/internal': 'core/src/internal.ts',
  '@craft-ts/core/testing': 'core/src/testing.ts',
  '@craft-ts/core/devtools': 'core/src/devtools.ts',
  '@craft-ts/component': 'component/src/index.ts',
  '@craft-ts/style': 'style/src/index.ts',
};

/** Remplace `avant`, présent une fois et une seule. */
export function remplacer(source, avant, apres) {
  const parts = source.split(avant);
  if (parts.length !== 2)
    throw new Error(`Motif trouvé ${parts.length - 1} fois : ${avant}`);
  return parts.join(apres);
}

async function construire(label, root, plugins, minify) {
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
  let octets = 0;
  for (const nom of await readdir(outDir, { recursive: true }))
    if (nom.endsWith('.js')) octets += (await stat(join(outDir, nom))).size;
  return { ...(await servir(label, root, outDir)), octets, modules };
}

/**
 * La page de E1. `changer` : sa source ; `changerNu` et `changerRendu` : les
 * deux modules de remplacement (témoins négatifs).
 */
export async function construirePage(
  nom,
  {
    label = nom,
    plugins = [],
    minify = 'oxc',
    changer = (source) => source,
    changerNu = (source) => source,
    changerRendu = (source) => source,
  } = {},
) {
  const { rapide, nu } = VARIANTES[nom];
  const root = join(tmp, 'pages', ESPACE, label);
  await mkdir(root, { recursive: true });
  await copyFile(join(e1, 'page/index.html.txt'), join(root, 'index.html'));
  const ecrire = async (fichier, source, changement) => {
    const texte = await readFile(source, 'utf8');
    await writeFile(join(root, fichier), changement(texte));
  };
  await ecrire('main.ts', join(e1, 'page/main.ts.txt'), changer);
  if (nu) await ecrire('etat-nu.ts', join(here, 'etat-nu.ts.txt'), changerNu);
  if (rapide) {
    await ecrire(
      'composant-rapide.ts',
      join(here, 'composant-rapide.ts.txt'),
      (source) => source,
    );
    await ecrire('rt-e1.ts', join(e1, 'rt-e1.ts.txt'), (source) =>
      changerRendu(source).replaceAll('__DEPOT__', () => RACINE),
    );
  }
  // À la place des alias : la page seule reçoit les modules de remplacement.
  const page = join(root, 'main.ts');
  const aiguillage = {
    name: 'aiguillage-de-la-page',
    enforce: 'pre',
    resolveId(id, importeur) {
      if (!id.startsWith('@craft-ts/')) return null;
      if (importeur?.split('?')[0] === page) {
        if (nu && id === '@craft-ts/core') return join(root, 'etat-nu.ts');
        if (rapide && id === '@craft-ts/component')
          return join(root, 'composant-rapide.ts');
      }
      if (!ENTREES[id]) throw new Error(`Entrée inconnue : ${id}`);
      return join(RACINE, 'libs', ENTREES[id]);
    },
  };
  return construire(label, root, [aiguillage, ...plugins], minify);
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
