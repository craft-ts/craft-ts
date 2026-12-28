// Critère D : ce que l'écriture `.tsrx` change dans les paquets construits.
// L'application est construite deux fois, la route `/tsrx-orders` pointant sur
// la page `.tsrx` puis sur la même page en hyperscript, sous le même nom.
// Usage : node libs/tsrx/tools/measure-bundles.mjs
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const folder = 'apps/demo/src/app/examples';
const routes = 'apps/demo/src/app/app.routes.ts';
const copy = `${folder}/tsrx/loading-orders-tsrx.ts`;
const original = readFileSync(routes, 'utf8');

const build = () => {
  execFileSync(
    'npx',
    ['vite', 'build', '--config', 'apps/demo/vite.config.ts'],
    {
      stdio: 'ignore',
    },
  );
  return readdirSync('dist/apps/demo', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(js|css|html)$/.test(entry.name))
    .map((entry) => {
      const code = readFileSync(`${entry.parentPath}/${entry.name}`);
      // Sans les empreintes de contenu, qui changent en cascade.
      const unhashed = (text) => text.replace(/-[\w-]{8}(?=\.(js|css)\b)/g, '');
      return {
        name: unhashed(entry.name),
        text: unhashed(code.toString()),
        bytes: code.length,
        gzip: gzipSync(code).length,
      };
    });
};
const total = (files, key) => files.reduce((sum, file) => sum + file[key], 0);
// Plusieurs fichiers peuvent porter le même nom sans empreinte.
const contents = (files, name) =>
  files
    .filter((file) => file.name === name)
    .map((file) => file.text)
    .sort()
    .join('\n');

try {
  const tsrx = build();
  writeFileSync(
    copy,
    readFileSync(`${folder}/component/loading-orders.ts`, 'utf8')
      .replaceAll("from './", "from '../component/")
      .replaceAll(
        'export const loadingOrders ',
        'export const loadingOrdersTsrx ',
      )
      .replaceAll(
        "craftComponent('loadingOrders'",
        "craftComponent('loadingOrdersTsrx'",
      ) + '\nexport default loadingOrdersTsrx;\n',
  );
  writeFileSync(
    routes,
    original.replace('loading-orders-tsrx.tsrx', 'loading-orders-tsrx'),
  );
  const hyperscript = build();

  for (const key of ['bytes', 'gzip'])
    console.log(
      `total ${key} : hyperscript ${total(hyperscript, key)}, tsrx ${total(tsrx, key)}`,
    );
  const names = new Set([...tsrx, ...hyperscript].map((file) => file.name));
  const changed = [...names].filter(
    (name) => contents(tsrx, name) !== contents(hyperscript, name),
  );
  console.log(
    `fichiers : ${hyperscript.length} et ${tsrx.length}, noms différents en contenu : ${changed.length}`,
  );
  for (const name of changed) {
    console.log(`  ${name}`);
    if (name.includes('tsrx')) {
      console.log(`    hyperscript : ${contents(hyperscript, name)}`);
      console.log(`    tsrx        : ${contents(tsrx, name)}`);
    }
  }
} finally {
  writeFileSync(routes, original);
  rmSync(copy, { force: true });
}
