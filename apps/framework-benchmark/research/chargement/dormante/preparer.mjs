// Prépare la page dormante de `/counter` et `/herbier`, sans modifier `libs/` ni
// `apps/demo` : copie les sources sous `tmp/`, construit le client et le rendu
// serveur, rend les pages, écrit `tmp/chargement/dormante/` et `poids.json`.
// Suppose `npx nx run demo:build:production --skipSync` déjà fait.
//
//   node apps/framework-benchmark/research/chargement/dormante/preparer.mjs
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { minifySync } from 'rolldown/experimental';
import { build } from 'vite';

const ICI = import.meta.dirname;
const RACINE = resolve(ICI, '../../../../..');
const TRAVAIL = join(RACINE, 'tmp/chargement/dormante-travail');
const DEMO = join(RACINE, 'dist/apps/demo');
const SORTIE = join(RACINE, 'tmp/chargement/dormante');
const ROUTES = {
  '/counter': 'src/app/examples/primitives/counter/counter.ts',
  '/herbier': 'src/app/examples/herbier/herbier-gallery.ts',
};

const exiger = (condition, message) => {
  if (!condition) throw new Error(message);
};
const gz = (texte) => gzipSync(texte, { level: 9 }).length;
const taille = (texte) => ({
  brut: Buffer.byteLength(texte),
  gzip: gz(texte),
});
const lister = (dossier) =>
  readdirSync(dossier, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dossier, join(e.parentPath, e.name)));

exiger(existsSync(join(DEMO, 'index.html')), `construire d'abord ${DEMO}`);

// 1. Sources, sans le `.txt`.
rmSync(TRAVAIL, { recursive: true, force: true });
mkdirSync(TRAVAIL, { recursive: true });
for (const nom of readdirSync(ICI))
  if (nom.endsWith('.txt'))
    cpSync(join(ICI, nom), join(TRAVAIL, nom.slice(0, -4)));

// 2. Constructions.
await build({ configFile: join(TRAVAIL, 'vite.client.ts') });
await build({ configFile: join(TRAVAIL, 'vite.serveur.ts') });

// 3. La variante : toute la construction de référence, plus les fichiers du client.
const CLIENT = join(TRAVAIL, 'client');
rmSync(SORTIE, { recursive: true, force: true });
cpSync(DEMO, SORTIE, { recursive: true });
let communs = 0;
for (const nom of lister(CLIENT)) {
  if (nom.startsWith('.vite')) continue;
  const cible = join(SORTIE, nom);
  if (existsSync(cible)) {
    exiger(
      readFileSync(cible).equals(readFileSync(join(CLIENT, nom))),
      `même nom, contenu différent : ${nom}`,
    );
    communs++;
    continue;
  }
  mkdirSync(dirname(cible), { recursive: true });
  cpSync(join(CLIENT, nom), cible);
}

const manifeste = JSON.parse(
  readFileSync(join(CLIENT, '.vite/manifest.json'), 'utf8'),
);
const entree = Object.keys(manifeste).find((k) => k.endsWith('reveil.ts'));
exiger(entree, 'entrée reveil.ts absente du manifeste');
const fermeture = (cle, vus = new Set()) => {
  exiger(manifeste[cle], `clé absente du manifeste : ${cle}`);
  if (!vus.has(cle)) {
    vus.add(cle);
    for (const i of manifeste[cle].imports ?? []) fermeture(i, vus);
  }
  return vus;
};

const index = readFileSync(join(DEMO, 'index.html'), 'utf8');
const feuilles = [...index.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map(
  (m) => m[1],
);
const feuillesClient = manifeste[entree].css ?? [];
exiger(
  feuilles.length === 1 && feuillesClient.length === 1,
  `une feuille attendue : ${feuilles} / ${feuillesClient}`,
);
exiger(
  readFileSync(join(DEMO, feuilles[0])).equals(
    readFileSync(join(CLIENT, feuillesClient[0])),
  ),
  'les deux feuilles CSS diffèrent',
);

const remplacer = (texte, motif, valeur) => {
  exiger(
    typeof motif === 'string'
      ? texte.includes(motif)
      : texte.search(motif) >= 0,
    `motif absent : ${motif}`,
  );
  // Toujours une fonction : un `$` dans la valeur ne doit pas être interprété.
  return texte.replace(motif, () => valeur);
};

// 4. Les pages.
const { rendre } = await import(
  pathToFileURL(join(TRAVAIL, 'serveur/serveur.mjs')).href
);
const source = readFileSync(join(ICI, 'ecouteur.js.txt'), 'utf8');
const poids = { index: taille(index), cssIdentique: true, communs, routes: {} };

for (const [route, fichierRoute] of Object.entries(ROUTES)) {
  const rendu = await rendre(route);
  const precharge = [
    ...new Set([...fermeture(entree), ...fermeture(fichierRoute)]),
  ].map((k) => `/${manifeste[k].file}`);
  let code = remplacer(
    source,
    /PRECHARGE\) \{/,
    `${JSON.stringify(precharge)}) {`,
  );
  code = remplacer(
    code,
    'import(ENTREE)',
    `import(${JSON.stringify(`/${manifeste[entree].file}`)})`,
  );
  const ecouteur = minifySync('ecouteur.js', code).code.trim();
  exiger(!/PRECHARGE|ENTREE/.test(ecouteur), 'jeton non remplacé');

  let html = index.replace(/\s*<script type="module"[^>]*><\/script>/g, '');
  html = html.replace(/\s*<link rel="modulepreload"[^>]*>/g, '');
  exiger(!/type="module"|modulepreload/.test(html), 'module encore présent');
  html = remplacer(html, `/${feuilles[0]}`, `/${feuillesClient[0]}`);
  html = remplacer(
    html,
    '<craft-root></craft-root>',
    `${rendu.html}<script>${ecouteur.replace(/<\/script/g, '<\\/script')}</script>`,
  );
  mkdirSync(join(SORTIE, route), { recursive: true });
  writeFileSync(join(SORTIE, route, 'index.html'), html);

  const sansCles = rendu.html
    .replace(/ data-craft-hk="[^"]*"/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  poids.routes[route] = {
    ecouteur: taille(ecouteur),
    fichiersPrecharges: precharge.length,
    page: taille(html),
    rendu: taille(rendu.html),
    renduSansClesNiMarqueurs: taille(sansCles),
    instantane: rendu.snapshot,
  };
  console.log(route, JSON.stringify(poids.routes[route]));
}
writeFileSync(join(SORTIE, '..', 'poids.json'), JSON.stringify(poids, null, 2));
// `appConfig` laisse des minuteries ouvertes dans Node.
process.exit(0);
