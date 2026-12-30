// Ce que `verif.mjs` et `mesure.mjs` partagent : préparer la racine Vite et les
// racines de bibliothèques sous `tmp/`, construire, servir, et les données de
// la requête.
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { productionOnly } from '../../../production-only.mjs';

export const here = dirname(fileURLToPath(import.meta.url));
export const repo = resolve(here, '../../../../..');
export const tmp = join(repo, 'tmp/enregistrement/e1');
const pageRoot = join(tmp, 'page');

const CLIENTS = ['Faure', 'Durand', 'Morel', 'Petit', 'Leroy', 'Moreau'];
const ARTICLES = ['Papier', 'Encre', 'Colle'];

/** `n` à 0 : 4 commandes ouvertes (101 à 104), 3 closes (103 à 105). */
export function commandes(etat, n) {
  const closes = etat === 'closes';
  const premier = closes ? 103 : 101;
  return Array.from({ length: n > 0 ? n : closes ? 3 : 4 }, (_, i) => ({
    id: premier + i,
    client: CLIENTS[(premier - 101 + i) % CLIENTS.length],
    article: ARTICLES[(premier - 101 + i) % ARTICLES.length],
    prix: 3 + ((premier - 101 + i) % 4),
  }));
}

/** La réponse servie, constante : ni date ni en-tête variable. */
export function reponse(url) {
  const params = new URL(url).searchParams;
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(
      commandes(params.get('etat'), Number(params.get('n'))),
    ),
  };
}

const servers = [];

export async function construire(
  label,
  mode,
  options = [],
  { minify = false } = {},
) {
  await mkdir(pageRoot, { recursive: true });
  for (const file of ['main.ts', 'index.html'])
    await copyFile(join(here, 'page', `${file}.txt`), join(pageRoot, file));
  const root = join(tmp, 'racines', label);
  execFileSync(
    process.execPath,
    [join(here, 'prepare.mjs'), root, mode, 'facade', ...options],
    { stdio: 'ignore' },
  );
  const lib = (path) => join(root, 'libs', path);
  const outDir = join(tmp, 'dist', label);
  await build({
    configFile: false,
    root: pageRoot,
    logLevel: 'error',
    plugins: [productionOnly()],
    resolve: {
      alias: {
        '@craft-ts/core/testing': lib('core/src/testing.ts'),
        '@craft-ts/core/devtools': lib('core/src/devtools.ts'),
        '@craft-ts/core/internal': lib('core/src/internal.ts'),
        '@craft-ts/core': lib('core/src/index.ts'),
        '@craft-ts/component': lib('component/src/index.ts'),
        '@craft-ts/style': lib('style/src/index.ts'),
      },
    },
    build: { outDir, emptyOutDir: true, minify: minify ? 'oxc' : false },
  });
  const server = await preview({
    configFile: false,
    root: pageRoot,
    logLevel: 'error',
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0 },
  });
  servers.push(server);
  return {
    label,
    mode,
    url: `http://127.0.0.1:${server.httpServer.address().port}/`,
  };
}

export async function fermerServeurs() {
  for (const server of servers.splice(0))
    await new Promise((done) => server.httpServer.close(done));
}
