#!/usr/bin/env node
// Écrit le prototype sous une racine de bibliothèques que `page-lab.mjs`
// accepte : PAGE_VARIANTS="direct=craft-page@<racine>".
//   node apps/framework-benchmark/research/runtime-direct/prepare.mjs [racine] [variantes…]
// Variantes : `contrats` (identités, registre, cibles nommées), et trois coûts
// du moteur actuel remis un par un : `cedees`, `injecteurs`, `cellules`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] ?? 'tmp/perf-lab/runtime-direct');
const files = {
  'libs/core/src/index.ts': "export * from '../../rt';\n",
  'libs/core/src/internal.ts': "export * from '../../rt';\n",
  'libs/core/src/testing.ts': 'export {};\n',
  'libs/core/src/devtools.ts': 'export {};\n',
  'libs/component/src/index.ts': "export * from '../../rt';\n",
  'libs/style/src/index.ts': 'export {};\n',
};
for (const [file, content] of Object.entries(files)) {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), content);
}
let source = await readFile(join(here, 'rt.ts.txt'), 'utf8');
const flags = {
  contrats: 'CONTRACTS',
  cedees: 'YIELDS',
  injecteurs: 'INJECTORS',
  cellules: 'CELLS',
};
for (const name of process.argv.slice(3)) {
  const off = `const ${flags[name]}: boolean = false;`;
  if (!source.includes(off)) throw new Error(`Unknown variant: ${name}`);
  source = source.replace(off, `const ${flags[name]}: boolean = true;`);
}
await writeFile(join(root, 'libs/rt.ts'), source);
console.log(root);
