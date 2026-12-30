#!/usr/bin/env node
// Règle 7 : la variante élargie repasse les 18 contrôles de E0 sur la page du
// banc. Le script de E0 n'est pas modifié : une copie, chemins remplacés, est
// écrite sous `tmp/` et utilise le `prepare.mjs` de ce dossier (donc
// `rt-e1.ts.txt` et la façade de E1). En plus des 18 contrôles : 0 différence,
// numéros d'instance compris, dans les quatre C1.
//   NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... node \
//     apps/framework-benchmark/research/enregistrement/e1/verif-banc.mjs
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { here, repo, tmp } from './commun.mjs';

const app = resolve(here, '../../..');
const bench = join(tmp, 'bench');
await mkdir(bench, { recursive: true });

let source = await readFile(join(here, '../verif.mjs'), 'utf8');
function remplacer(from, to) {
  if (!source.includes(from)) throw new Error(`Missing line: ${from}`);
  source = source.replaceAll(from, () => to);
}
remplacer('dirname(fileURLToPath(import.meta.url))', JSON.stringify(here));
remplacer("resolve(here, '../..')", JSON.stringify(app));
remplacer(
  "'../../production-only.mjs'",
  JSON.stringify(join(app, 'production-only.mjs')),
);
remplacer("join(repo, 'tmp/enregistrement')", JSON.stringify(bench));
remplacer("join(here, 'mesures')", JSON.stringify(join(bench, 'mesures')));
const copie = join(bench, 'verif-e0.mjs');
await writeFile(copie, source);

const run = spawnSync(process.execPath, [copie], {
  cwd: repo,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
process.stdout.write(run.stdout);
process.stderr.write(run.stderr);
if (run.status !== 0) process.exit(1);

const rapport = JSON.parse(
  await readFile(join(bench, 'mesures/verif.json'), 'utf8'),
);
const controles = run.stdout.split('\n').filter((l) => l.startsWith('ok '));
const c1 = Object.fromEntries(
  Object.entries(rapport.c1).map(([key, r]) => [
    key,
    { differences: r.differences, gestesDifferents: r.gestesDifferents },
  ]),
);
const passe =
  controles.length === 18 &&
  Object.keys(c1).length === 4 &&
  Object.values(c1).every((r) => r.differences === 0);
await mkdir(join(here, 'mesures'), { recursive: true });
await writeFile(
  join(here, 'mesures/verif-banc.json'),
  JSON.stringify({ passe, controles, c1 }, null, 2) + '\n',
);
console.log(
  `${passe ? 'ok   ' : 'ÉCHEC'} E1 sur la page du banc : ${controles.length} contrôles de E0, différences dans les quatre C1 : ${Object.values(c1).map((r) => r.differences)}`,
);
process.exit(passe ? 0 : 1);
