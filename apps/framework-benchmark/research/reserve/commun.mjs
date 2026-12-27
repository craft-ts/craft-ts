// Construction, service et ouverture de la page de mesure, pour les scripts de
// ce dossier. Mêmes alias et mêmes réglages de build que `page-lab.mjs`.
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { productionOnly, requireProduction } from '../../production-only.mjs';

process.env.NODE_ENV ??= 'production';
requireProduction();

export const ici = dirname(fileURLToPath(import.meta.url));
export const depot = resolve(ici, '../../../..');
export const banc = join(depot, 'apps/framework-benchmark');
const configFile = join(banc, 'vite.config.mjs');

export function preparer(racine, drapeaux = []) {
  execFileSync(
    process.execPath,
    [join(ici, 'prepare.mjs'), racine, ...drapeaux],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  return racine;
}

/** Construit `craft-page` avec les bibliothèques de `racine`, puis la sert. */
export async function servir(racine, outDir) {
  const lib = (chemin) => join(racine, 'libs', chemin);
  await build({
    configFile,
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
    build: {
      outDir,
      emptyOutDir: true,
      minify: 'oxc',
      rolldownOptions: {
        input: { 'craft-page': join(banc, 'craft-page/index.html') },
      },
    },
  });
  const serveur = await preview({
    configFile,
    logLevel: 'error',
    build: { outDir },
  });
  return {
    url: `http://127.0.0.1:${serveur.httpServer.address().port}/craft-page/?scale=1`,
    close: () => new Promise((fait) => serveur.httpServer.close(fait)),
  };
}

export const images = (page) =>
  page.evaluate(
    () =>
      new Promise((fait) =>
        requestAnimationFrame(() => requestAnimationFrame(fait)),
      ),
  );

export async function ouvrir(browser, url) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const erreurs = [];
  page.on('pageerror', (erreur) => erreurs.push(erreur.message));
  page.on('console', (message) => {
    if (message.type() === 'error') erreurs.push(message.text());
  });
  await page.goto(url);
  await page.waitForFunction(
    () => Number.isFinite(window.__bench?.bootstrapMs),
    undefined,
    { timeout: 30000 },
  );
  await images(page);
  return { context, page, erreurs };
}

export async function action(page, nom) {
  await page.evaluate((n) => window.__bench.run(n), nom);
  await images(page);
}
