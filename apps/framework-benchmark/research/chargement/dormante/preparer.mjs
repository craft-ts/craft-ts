// Prépare la page dormante, sans modifier `libs/` ni `apps/demo` : copie les
// sources sous `tmp/`, construit le client et le rendu serveur, rend les pages,
// écrit `tmp/chargement/dormante/` (écouteur de C2), `dormante-repos/` (écouteur
// candidat de D1) et `poids.json`.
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
const EXEMPLES = 'src/app/examples';
// Les variantes ne diffèrent que par l'écouteur en ligne.
const VARIANTES = {
  dormante: { source: 'ecouteur.js.txt', cle: 'ecouteur' },
  'dormante-repos': {
    source: 'ecouteur-repos.js.txt',
    cle: 'ecouteurRepos',
  },
};
// Clés du manifeste de chaque route : ses modules paresseux.
const ROUTES = {
  '/counter': ['primitives/counter/counter.ts'],
  '/herbier': ['herbier/herbier-gallery.ts'],
  '/css-vars': ['component/css-vars-demo.ts'],
  '/view-transitions': [
    'routes/view-transitions/view-transitions.routes.ts',
    'routes/view-transitions/gallery.ts',
  ],
  '/slow-page': [
    'routes/slow-page/slow-page.routes.ts',
    'routes/slow-page/slow-page.ts',
  ],
  '/login-form': ['primitives/forms/login-form.ts'],
  '/full-demo': ['primitives/full-demo/full-demo.ts'],
  '/list-with-pagination': [
    'primitives/list-with-pagination/list-with-pagination.ts',
  ],
  '/query/1': ['primitives/query/query.ts'],
};
// Liste manuelle des routes qui agissent sans geste : réveil au repos.
const AGIT_SEULE = ['/query/1'];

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

// 3. Les variantes : toute la construction de référence, plus les fichiers du
// client.
const CLIENT = join(TRAVAIL, 'client');
const sortie = (variante) => join(RACINE, 'tmp/chargement', variante);
let communs = 0;
for (const variante of Object.keys(VARIANTES)) {
  const SORTIE = sortie(variante);
  rmSync(SORTIE, { recursive: true, force: true });
  cpSync(DEMO, SORTIE, { recursive: true });
  communs = 0;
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
// Défaut de `libs/` : sur `/slow-page`, le rendu serveur lève hors promesse
// (`craft-router-outlet.ts`, `getElementById` absent du document serveur). Seul ce
// message est avalé, et compté dans `poids.json` : c'est une condition.
const DEFAUT_SERVEUR = 'this.document.getElementById is not a function';
let defautsServeur = 0;
process.on('uncaughtException', (erreur) => {
  if (erreur?.message !== DEFAUT_SERVEUR) {
    console.error(erreur);
    process.exit(1);
  }
  defautsServeur++;
});

const { rendre } = await import(
  pathToFileURL(join(TRAVAIL, 'serveur/serveur.mjs')).href
);
const poids = { index: taille(index), cssIdentique: true, communs, routes: {} };

for (const [route, modules] of Object.entries(ROUTES)) {
  const rendu = await rendre(route);
  const precharge = [
    ...new Set(
      [entree, ...modules.map((m) => `${EXEMPLES}/${m}`)].flatMap((cle) => [
        ...fermeture(cle),
      ]),
    ),
  ].map((k) => `/${manifeste[k].file}`);
  const sansCles = rendu.html
    .replace(/ data-craft-hk="[^"]*"/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  const mesure = {
    fichiersPrecharges: precharge.length,
    rendu: taille(rendu.html),
    renduSansClesNiMarqueurs: taille(sansCles),
    instantane: rendu.snapshot,
    agitSeule: AGIT_SEULE.includes(route),
  };

  for (const [variante, { source, cle }] of Object.entries(VARIANTES)) {
    let code = readFileSync(join(ICI, source), 'utf8');
    const liste = JSON.stringify(precharge);
    if (variante === 'dormante')
      code = remplacer(code, /PRECHARGE\) \{/, `${liste}) {`);
    else {
      code = remplacer(code, '= PRECHARGE;', `= ${liste};`);
      code = remplacer(code, '= AUTO;', `= ${mesure.agitSeule};`);
    }
    code = remplacer(
      code,
      'import(ENTREE)',
      `import(${JSON.stringify(`/${manifeste[entree].file}`)})`,
    );
    const ecouteur = minifySync('ecouteur.js', code).code.trim();
    exiger(!/PRECHARGE|ENTREE|\bAUTO\b/.test(ecouteur), 'jeton non remplacé');
    exiger(
      gz(ecouteur) < 5000,
      `écouteur ${variante} de ${route} : ${gz(ecouteur)} octets gzip`,
    );

    let html = index.replace(/\s*<script type="module"[^>]*><\/script>/g, '');
    html = html.replace(/\s*<link rel="modulepreload"[^>]*>/g, '');
    exiger(!/type="module"|modulepreload/.test(html), 'module encore présent');
    html = remplacer(html, `/${feuilles[0]}`, `/${feuillesClient[0]}`);
    html = remplacer(
      html,
      '<craft-root></craft-root>',
      `${rendu.html}<script>${ecouteur.replace(/<\/script/g, '<\\/script')}</script>`,
    );
    mkdirSync(join(sortie(variante), route), { recursive: true });
    writeFileSync(join(sortie(variante), route, 'index.html'), html);

    mesure[cle] = taille(ecouteur);
    // `page` reste celle de la dormante de C2, lue par `rapport.mjs`.
    mesure[variante === 'dormante' ? 'page' : 'pageRepos'] = taille(html);
  }
  poids.routes[route] = mesure;
  console.log(route, JSON.stringify(mesure));
}
// Le défaut est levé dans une microtâche ou une minuterie : lui laisser le temps.
await new Promise((d) => setTimeout(d, 200));
poids.defautServeur = { message: DEFAUT_SERVEUR, fois: defautsServeur };
console.log('défaut du rendu serveur avalé', defautsServeur, 'fois');
writeFileSync(
  join(RACINE, 'tmp/chargement/poids.json'),
  JSON.stringify(poids, null, 2),
);
// `appConfig` laisse des minuteries ouvertes dans Node.
process.exit(0);
