// Installe les dépendances du prototype dans `libs/tsrx/node_modules` et les
// rend visibles de `apps/demo`, sans toucher au `node_modules` de la racine
// (partagé entre plusieurs copies de travail).
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const library = join(import.meta.dirname, '..');
const workspace = join(library, '../..');
const modules = join(library, 'node_modules');

if (!existsSync(join(modules, '@tsrx/content-mapper'))) {
  const staging = mkdtempSync(join(tmpdir(), 'craft-tsrx-'));
  const { dependencies } = JSON.parse(
    readFileSync(join(library, 'package.json'), 'utf8'),
  );
  writeFileSync(
    join(staging, 'package.json'),
    JSON.stringify({ private: true, dependencies }),
  );
  execFileSync(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--legacy-peer-deps',
    ],
    { cwd: staging, stdio: 'inherit' },
  );
  cpSync(join(staging, 'node_modules'), modules, {
    recursive: true,
    verbatimSymlinks: true,
  });
  rmSync(staging, { recursive: true, force: true });
}

for (const [name, target] of [
  ['@craft-ts/tsrx', library],
  ['@tsrx/content-mapper', join(modules, '@tsrx/content-mapper')],
]) {
  const link = join(workspace, 'apps/demo/node_modules', name);
  mkdirSync(dirname(link), { recursive: true });
  rmSync(link, { recursive: true, force: true });
  symlinkSync(relative(dirname(link), target), link);
}
