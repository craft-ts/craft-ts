#!/usr/bin/env node
// Écrit une racine de façade pour `page-lab.mjs` : les vraies sources, avec le
// second moteur installé. PAGE_VARIANTS="moteur2=craft-page@<racine>".
//   node apps/framework-benchmark/research/moteur-2/prepare.mjs [racine]
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [target = 'tmp/perf-lab/moteur-2', ...extra] = process.argv.slice(2);
if (extra.length > 0) throw new Error(`Unexpected argument: ${extra[0]}`);
const root = resolve(target);
const repo = resolve(here, '../../../..');
const quoted = (path) => JSON.stringify(join(repo, path));
const real = (path) => `export * from ${quoted(path)};\n`;
const direct = 'libs/component/src/lib/render/direct';

const files = {
  'libs/core/src/index.ts': real('libs/core/src/index.ts'),
  'libs/core/src/internal.ts': real('libs/core/src/internal.ts'),
  'libs/core/src/testing.ts': real('libs/core/src/testing.ts'),
  'libs/core/src/devtools.ts': real('libs/core/src/devtools.ts'),
  'libs/style/src/index.ts': real('libs/style/src/index.ts'),
  // L'appel est explicite : le paquet déclare `sideEffects: false`.
  // `countDirectMounts` est exposée sans être appelée : un observateur posé
  // d'office fausserait les mesures.
  'libs/component/src/index.ts': [
    `import { installDirectEngine } from ${quoted(`${direct}/install.ts`)};`,
    `import { countDirectMounts } from ${quoted(`${direct}/direct-mount-node.ts`)};`,
    `export * from ${quoted('libs/component/src/index.ts')};`,
    'installDirectEngine();',
    '(globalThis as any).__craftMoteur2 = { countDirectMounts };',
    '',
  ].join('\n'),
};
for (const [file, content] of Object.entries(files)) {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), content);
}
console.log(root);
