#!/usr/bin/env node
// Écrit une racine de bibliothèques que `page-lab.mjs` accepte.
//   node prepare.mjs <racine> complet|rapide [facade] [actif]
//        [decale-lignes] [lignes-stables] [sans-composant] [sans-resync]
// complet : le moteur actuel. rapide : `rt-e1.ts.txt` (la variante
// élargie). facade : `facade.ts.txt` au démarrage (enregistreur si l'URL
// porte `sonde`, toujours avec `actif`). Les quatre dernières options sont les
// témoins négatifs.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../..');
const [target, mode, ...options] = process.argv.slice(2);
const witnesses = {
  'decale-lignes': 'lignes',
  'lignes-stables': 'stables',
  'sans-composant': 'sans-composant',
  'sans-resync': 'sans-resync',
};
const known = ['facade', 'actif', ...Object.keys(witnesses)];
const chosen = options.filter((option) => option in witnesses);
if (
  !target ||
  !['complet', 'rapide'].includes(mode) ||
  options.some((option) => !known.includes(option)) ||
  (options.includes('actif') && !options.includes('facade')) ||
  chosen.length > 1 ||
  (chosen.length && mode !== 'rapide')
)
  throw new Error(`prepare.mjs: arguments ${process.argv.slice(2).join(' ')}`);

const root = resolve(target);
const quoted = (path) => JSON.stringify(join(repo, path));
const real = (path) => `export * from ${quoted(path)};\n`;
const files = {};
for (const file of ['index', 'internal', 'testing', 'devtools'])
  files[`libs/core/src/${file}.ts`] = real(`libs/core/src/${file}.ts`);
files['libs/style/src/index.ts'] = real('libs/style/src/index.ts');

const component = 'libs/component/src/index.ts';
const engine =
  mode === 'rapide' ? JSON.stringify(join(root, 'libs/rt')) : quoted(component);
const facade = options.includes('facade');
// Les exports nommés l'emportent sur l'étoile.
files[component] =
  real(component) +
  (facade
    ? `export { provideCraftRootComponent } from ${engine};\n` +
      "export { bootstrapCraft } from '../../facade';\n"
    : mode === 'rapide'
      ? `export { bootstrapCraft, provideCraftRootComponent } from ${engine};\n`
      : '');

function replace(source, from, to) {
  if (!source.includes(from)) throw new Error(`Missing line: ${from}`);
  return source.replaceAll(from, () => to);
}
if (facade) {
  let source = await readFile(join(here, 'facade.ts.txt'), 'utf8');
  source = replace(source, "'__MOTEUR__'", engine);
  source = replace(source, '__DEPOT__', repo);
  if (options.includes('actif'))
    source = replace(
      source,
      'const ACTIF: boolean = false;',
      'const ACTIF: boolean = true;',
    );
  files['libs/facade.ts'] = source;
}
if (mode === 'rapide') {
  let source = await readFile(join(here, 'rt-e1.ts.txt'), 'utf8');
  source = replace(source, '__DEPOT__', repo);
  for (const option of chosen)
    source = replace(
      source,
      "const DECALE: string = '';",
      `const DECALE: string = '${witnesses[option]}';`,
    );
  files['libs/rt.ts'] = source;
}
for (const [file, content] of Object.entries(files)) {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), content);
}
console.log(root);
