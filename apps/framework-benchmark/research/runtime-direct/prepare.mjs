#!/usr/bin/env node
// Écrit le prototype sous une racine de bibliothèques que `page-lab.mjs`
// accepte : PAGE_VARIANTS="direct=craft-page@<racine>".
//   node apps/framework-benchmark/research/runtime-direct/prepare.mjs [racine] [variantes…]
// Variantes : `contrats` (identités, registre, cibles nommées), et trois coûts
// du moteur actuel remis un par un : `cedees`, `injecteurs`, `cellules`.
// `coeur` : la couche de rendu seule (`rt-coeur.ts.txt`) sur le vrai cœur,
// avec `leger` pour le pilote léger (sinon le pilote actuel), et
// `descriptions` pour les vraies descriptions de `@craft-ts/component` (S3) :
// la sonde ne garde alors que le démarrage, le montage et les liaisons.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] ?? 'tmp/perf-lab/runtime-direct');
const names = process.argv.slice(3);
const coeur = names.includes('coeur');
const repo = resolve(here, '../../../..');
const descriptions = coeur && names.includes('descriptions');
const quoted = (path) => JSON.stringify(join(repo, path));
const real = (path) => `export * from ${quoted(path)};\n`;
const core = (file) => real(join('libs/core/src', file));
const files = {
  'libs/core/src/index.ts': coeur
    ? core('index.ts')
    : "export * from '../../rt';\n",
  'libs/core/src/internal.ts': coeur
    ? core('internal.ts')
    : "export * from '../../rt';\n",
  'libs/core/src/testing.ts': coeur ? core('testing.ts') : 'export {};\n',
  'libs/core/src/devtools.ts': coeur ? core('devtools.ts') : 'export {};\n',
  // Les deux exports nommés l'emportent sur l'étoile.
  'libs/component/src/index.ts': descriptions
    ? real('libs/component/src/index.ts') +
      "export { bootstrapCraft, provideCraftRootComponent } from '../../rt';\n"
    : "export * from '../../rt';\n",
  // Le vrai composant importe le vrai style.
  'libs/style/src/index.ts': descriptions
    ? real('libs/style/src/index.ts')
    : 'export {};\n',
};
for (const [file, content] of Object.entries(files)) {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), content);
}
let source = await readFile(
  join(here, coeur ? 'rt-coeur.ts.txt' : 'rt.ts.txt'),
  'utf8',
);
if (coeur) source = source.replace('__DEPOT__', repo);
const flags = coeur
  ? { leger: 'LIGHT', descriptions: 'DESCRIPTIONS' }
  : {
      contrats: 'CONTRACTS',
      cedees: 'YIELDS',
      injecteurs: 'INJECTORS',
      cellules: 'CELLS',
    };
for (const name of names) {
  if (name === 'coeur') continue;
  const off = `const ${flags[name]}: boolean = false;`;
  if (!source.includes(off)) throw new Error(`Unknown variant: ${name}`);
  source = source.replace(off, `const ${flags[name]}: boolean = true;`);
}
if (descriptions) {
  const stub =
    'const normalizeChildren: any = null, CRAFT_COMPONENT: any = null;';
  if (!source.includes(stub)) throw new Error('Missing line: descriptions');
  const lib = 'libs/component/src/lib';
  source = source.replace(
    stub,
    `import { normalizeChildren } from ${quoted(join(lib, 'render/vnode.ts'))};\n` +
      `import { CRAFT_COMPONENT } from ${quoted(join(lib, 'types.ts'))};`,
  );
}
await writeFile(join(root, 'libs/rt.ts'), source);
console.log(root);
