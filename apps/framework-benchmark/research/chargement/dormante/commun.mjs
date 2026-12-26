// Partagé par `controle.mjs` et `premier-clic.mjs` : serveur et gestes de base.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative, resolve } from 'node:path';

export const RACINE = resolve(import.meta.dirname, '../../../../..');
export const DOSSIERS = {
  ref: join(RACINE, 'tmp/chargement/ref'),
  dormante: join(RACINE, 'tmp/chargement/dormante'),
};

/** Le clic de chaque route et l'état attendu après lui (évalué dans la page). */
export const ROUTES = {
  '/counter': {
    present: '[data-testid=counter-page]',
    bouton: '[data-craft-name="counter-add"]',
    fini: `document.querySelector('[data-testid=counter-value]')?.textContent.trim() === '1'`,
  },
  '/herbier': {
    present: 'main h1',
    bouton: '[data-craft-name="toastTip"]',
    fini: `document.body.textContent.includes('Saved to the herbarium.')`,
  },
};

export const ARGUMENTS_CHROMIUM = [
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
];

const MIME = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
};

/**
 * Sert un dossier depuis la mémoire. `cache` : `/assets/` immuable et documents
 * en `no-store` (sinon tout en `no-store`). `pages` remplace un document.
 */
export async function servir(dossier, { cache = false, pages = {} } = {}) {
  if (!existsSync(join(dossier, 'index.html')))
    throw new Error(`pas d'index.html dans ${dossier}`);
  const fichiers = new Map(
    readdirSync(dossier, { recursive: true })
      .filter((n) => statSync(join(dossier, n)).isFile())
      .map((n) => [
        `/${relative(dossier, join(dossier, n))}`,
        readFileSync(join(dossier, n)),
      ]),
  );
  const demandes = [];
  const manquants = [];
  const serveur = createServer((requete, reponse) => {
    const chemin = decodeURIComponent(
      new URL(requete.url, 'http://x').pathname,
    );
    demandes.push(chemin);
    reponse.setHeader(
      'cache-control',
      cache && chemin.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-store',
    );
    let type = MIME[extname(chemin)] ?? 'application/octet-stream';
    let corps = fichiers.get(chemin);
    if (corps === undefined && !chemin.startsWith('/assets/')) {
      const propre = `${chemin.replace(/\/$/, '')}/index.html`;
      corps =
        pages[chemin] ?? fichiers.get(propre) ?? fichiers.get('/index.html');
      type = MIME['.html'];
    }
    if (corps === undefined) {
      manquants.push(chemin);
      reponse.statusCode = 404;
      return reponse.end();
    }
    reponse.setHeader('content-type', type);
    reponse.end(corps);
  });
  await new Promise((d) => serveur.listen(0, '127.0.0.1', d));
  return {
    url: `http://127.0.0.1:${serveur.address().port}`,
    demandes,
    manquants,
    fichiers,
    fermer: () => {
      serveur.closeAllConnections();
      serveur.close();
    },
  };
}

/** Erreurs de page et de console ; les polices externes coupées ne comptent pas. */
export function ecouterErreurs(page) {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('ERR_NAME_NOT_RESOLVED'))
      erreurs.push(m.text());
  });
  return erreurs;
}
