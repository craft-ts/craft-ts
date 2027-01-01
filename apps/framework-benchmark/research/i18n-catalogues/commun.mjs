// Sonde I0 : ce que le banc, la vérification et le tirage partagent.
//
// Le greffon n'est pas dans `libs/` de ce dépôt. Une racine est préparée hors du
// dépôt : les bibliothèques au commit de base, puis `greffon.diff`. Les pages et
// les constructions restent dans cette racine, effacée à la fin.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { productionOnly } from '../../production-only.mjs';
import { catalogue, langues } from './generer.mjs';

export const here = dirname(fileURLToPath(import.meta.url));
export const repo = resolve(here, '../../../..');
/** Le commit sur lequel `greffon.diff` s'applique. */
export const BASE = 'cc26f5d61';
export const VARIANTES = [
  'balise',
  'temoin',
  'greffon',
  'active',
  'active-greffon',
];
const GREFFONS = ['greffon', 'active-greffon'];
export const estActive = (variante) => variante.startsWith('active');

/** Une racine neuve : les bibliothèques de `BASE`, le correctif appliqué. */
export async function preparerRacine() {
  const racine = await mkdtemp(join(tmpdir(), 'i18n-catalogues-'));
  const archive = execFileSync(
    'git',
    [
      '-C',
      repo,
      'archive',
      '--format=tar',
      BASE,
      'libs/i18n',
      'libs/core',
      'libs/dev-tools',
      'libs/test-type',
      // Vite lit les tsconfig pour transformer les fichiers .ts.
      'tsconfig.base.json',
    ],
    { maxBuffer: 1e9 },
  );
  execFileSync('tar', ['-x', '-C', racine], { input: archive });
  execFileSync('patch', [
    '-p1',
    '-s',
    '-d',
    racine,
    '-i',
    join(here, 'greffon.diff'),
  ]);
  await symlink(
    join(repo, 'node_modules'),
    join(racine, 'node_modules'),
    'dir',
  );
  const i18n = join(racine, 'libs/i18n/src');
  const { craftI18n } = await import(
    pathToFileURL(join(i18n, 'plugin/vite.ts')).href
  );
  return {
    racine,
    i18n,
    craftI18n,
    // Le seul dossier créé ; le lien vers node_modules est ôté, pas suivi.
    nettoyer: () => rm(racine, { recursive: true, force: true }),
  };
}

/**
 * Écrit les sources d'un cas : `textes` textes au total, répartis entre `nombre`
 * langues, et les deux points d'entrée.
 */
export async function ecrireCas({ racine }, textes, nombre) {
  if (textes % nombre)
    throw new Error(`${textes} textes ne se partagent pas en ${nombre}.`);
  const dossier = join(racine, 'pages', `${textes}-${nombre}`);
  await mkdir(dossier, { recursive: true });
  const liste = langues(nombre);
  for (const langue of liste)
    writeFileSync(
      join(dossier, `${langue}.ts`),
      catalogue(langue, textes / nombre),
    );
  // Importé en premier : le repère précède les catalogues.
  writeFileSync(join(dossier, 'debut.ts'), "performance.mark('debut');\n");
  const fin =
    "performance.measure('evaluation', 'debut');\n" +
    '(window as any).catalogues = catalogues;\n';
  writeFileSync(
    join(dossier, 'tout.ts'),
    "import './debut.ts';\n" +
      liste.map((l) => `import { ${l} } from './${l}.ts';\n`).join('') +
      `const catalogues = [${liste.join(', ')}];\n` +
      fin,
  );
  // La langue active seule : les autres sont des morceaux jamais demandés.
  writeFileSync(
    join(dossier, 'active.ts'),
    "import './debut.ts';\n" +
      'const chargeurs: Record<string, () => Promise<any>> = {\n' +
      liste.map((l) => `  ${l}: () => import('./${l}.ts'),\n`).join('') +
      '};\n' +
      'const langue = document.documentElement.lang;\n' +
      'const catalogues = [(await chargeurs[langue]())[langue]];\n' +
      fin,
  );
  return { textes, nombre, dossier, liste };
}

/** Les fichiers JavaScript d'une construction. */
export const scripts = (dossier) =>
  readdirSync(dossier, { recursive: true })
    .filter((nom) => nom.endsWith('.js'))
    .sort();

/** Les morceaux que la page précharge : tout, sauf les langues non actives. */
const precharges = (dossier, liste) =>
  scripts(dossier).filter(
    (nom) => !liste.some((l) => l !== 'fr' && nom.replace(/\.js$/, '') === l),
  );

function octets(dossier, noms) {
  const contenus = noms.map((nom) => readFileSync(join(dossier, nom)));
  return {
    bruts: contenus.reduce((total, c) => total + c.length, 0),
    gzip: contenus.reduce((total, c) => total + gzipSync(c).length, 0),
  };
}

/** Une construction de production d'un cas. */
export async function construire(
  { i18n, craftI18n, racine },
  cas,
  variante,
  { sourcemap = false } = {},
) {
  const sortie = join(cas.dossier, `dist-${variante}`);
  await build({
    configFile: false,
    root: cas.dossier,
    logLevel: 'error',
    plugins: [
      productionOnly(),
      ...(GREFFONS.includes(variante) ? [craftI18n()] : []),
    ],
    resolve: {
      alias: {
        '@craft-ts/i18n': join(i18n, 'index.ts'),
        '@craft-ts/core': join(racine, 'libs/core/src/index.ts'),
      },
    },
    build: {
      target: 'es2022',
      outDir: sortie,
      emptyOutDir: true,
      sourcemap,
      chunkSizeWarningLimit: 1e6,
      rolldownOptions: {
        input: join(cas.dossier, estActive(variante) ? 'active.ts' : 'tout.ts'),
        output: { entryFileNames: 'e.js', chunkFileNames: '[name].js' },
      },
    },
  });
  const demandes = precharges(sortie, cas.liste);
  return {
    variante,
    sortie,
    demandes,
    octets: {
      construits: octets(sortie, scripts(sortie)),
      telecharges: octets(sortie, demandes),
    },
  };
}

/** Sert une construction depuis la mémoire, sans cache. */
export async function servir(dossier) {
  const fichiers = new Map(
    scripts(dossier).map((nom) => [
      `/${nom}`,
      readFileSync(join(dossier, nom)),
    ]),
  );
  const demandes = [];
  const serveur = createServer((requete, reponse) => {
    if (requete.url === '/')
      return void reponse
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end('<!doctype html><html lang="fr"><meta charset="utf-8"></html>');
    demandes.push(requete.url);
    const contenu = fichiers.get(requete.url);
    if (!contenu) return void reponse.writeHead(404).end();
    reponse
      .writeHead(200, {
        'content-type': 'text/javascript; charset=utf-8',
        'cache-control': 'no-store',
      })
      .end(contenu);
  });
  await new Promise((fait) => serveur.listen(0, '127.0.0.1', fait));
  return {
    url: `http://127.0.0.1:${serveur.address().port}/`,
    demandes,
    fermer: () =>
      new Promise((fait) => {
        serveur.close(fait);
        serveur.closeAllConnections();
      }),
  };
}

/**
 * Un chargement dans un contexte neuf (pas de cache de code). Les morceaux sont
 * préchargés, comme par une vraie page, puis le point d'entrée est importé.
 * - `evaluation` : du repère posé avant les catalogues à la fin ;
 * - `import` : durée de `import('/e.js')`, analyse du script comprise.
 * `lire` : l'empreinte des catalogues, hors des temps.
 */
export async function charger(browser, url, demandes, { lire = false } = {}) {
  const contexte = await browser.newContext();
  try {
    const page = await contexte.newPage();
    const erreurs = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') erreurs.push(m.text());
    });
    await page.goto(url);
    const releve = await page.evaluate(
      async ({ demandes, lire }) => {
        await Promise.all(
          demandes.map(
            (nom) =>
              new Promise((fait, rate) => {
                const lien = document.createElement('link');
                lien.rel = 'modulepreload';
                lien.href = `/${nom}`;
                lien.onload = fait;
                lien.onerror = rate;
                document.head.append(lien);
              }),
          ),
        );
        await new Promise((fait) =>
          requestAnimationFrame(() => setTimeout(fait, 50)),
        );
        const debut = performance.now();
        await import('/e.js');
        const duree = performance.now() - debut;
        const [{ duration }] = performance.getEntriesByName('evaluation');
        let empreinte = null;
        if (lire) {
          const resume = await crypto.subtle.digest(
            'SHA-1',
            new TextEncoder().encode(JSON.stringify(window.catalogues)),
          );
          empreinte = [...new Uint8Array(resume)]
            .map((octet) => octet.toString(16).padStart(2, '0'))
            .join('');
        }
        return { evaluation: duration, import: duree, empreinte };
      },
      { demandes, lire },
    );
    if (erreurs.length) throw new Error(`Erreur de page : ${erreurs[0]}`);
    return releve;
  } finally {
    await contexte.close();
  }
}

export function mediane(valeurs) {
  const triees = [...valeurs].sort((a, b) => a - b);
  const milieu = triees.length >> 1;
  return triees.length % 2
    ? triees[milieu]
    : (triees[milieu - 1] + triees[milieu]) / 2;
}

/**
 * Carré de Williams : sur `n` passes (`2n` si `n` est impair), chaque variante
 * prend chaque rang autant de fois et suit chaque autre autant de fois.
 */
export function ordre(liste, passe) {
  const n = liste.length;
  const premiere = liste.map((_, i) => (i % 2 ? (i + 1) / 2 : (n - i / 2) % n));
  const tournee = premiere.map((rang) => liste[(rang + passe) % n]);
  return n % 2 && Math.floor(passe / n) % 2 ? tournee.reverse() : tournee;
}

export const empreinteDe = (contenu) =>
  createHash('sha256').update(contenu).digest('hex').slice(0, 16);
