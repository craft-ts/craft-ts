// Sonde C0 : les variantes de la page « Commandes » de la sonde E1. Seuls
// `LigneCommande` et `LigneArticle` sont réécrits ; tout le reste du source est
// le texte d'origine. API publique seulement.
//
// Échelle : chaque barreau (v1 à v8) retire une brique au précédent ; le coût
// d'une brique est la différence entre deux barreaux, et l'ordre compte.
// Ajouts (p1 à p4) : la page d'origine, plus une brique par ligne.
//
//   node apps/framework-benchmark/research/coeur/variantes-page.mjs
// écrit les sources sous `tmp/coeur/pages/`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
const repo = resolve(ici, '../../../..');
const ORIGINE = join(ici, '../enregistrement/e1/page/main.ts.txt');

const METHODES = { etat: 'methodes' };
const CORPS_SIMPLE = { corpsSimple: true };
const V5 = { ...CORPS_SIMPLE, ifNode: false };
const V6 = { ...V5, ecouteurs: false };
const V7 = { ...V6, liaisons: false };

/**
 * `etat` : 'methodes' (la page), 'insertion' (insertion vide), 'nu' (sans
 * insertion), absent (pas d'état). `plus` : une ligne ajoutée à chaque corps.
 * `boutons` : la variante garde ses boutons, le parcours entier vaut pour elle.
 */
export const VARIANTES = {
  'v0-reecrite': { ...METHODES, boutons: true },
  'v1-sans-methode': { etat: 'insertion' },
  'v2-sans-insertion': { etat: 'nu' },
  'v3-sans-etat': {},
  'v4-corps-simple': CORPS_SIMPLE,
  'v5-sans-ifnode': V5,
  'v6-sans-ecouteur': V6,
  'v7-sans-liaison': V7,
  'v8-sans-composant': { ...V7, composant: false },
  'p1-etat-en-plus': {
    ...METHODES,
    boutons: true,
    plus: `yield* state('extra', 0);`,
  },
  'p2-etat-et-methode-en-plus': {
    ...METHODES,
    boutons: true,
    plus: `yield* state('extra', 0, function* ({ update }) {
    yield* craftMethod('agir', () => update((n) => n + 1));
  });`,
  },
  'p3-computed-en-plus': {
    ...METHODES,
    boutons: true,
    plus: `yield* craftComputed('extra', function* () {
    return 1;
  });`,
  },
  'p4-service-en-plus': {
    ...METHODES,
    boutons: true,
    service: true,
    plus: `yield* Ligne();`,
  },
};

const lignes = (...parts) => parts.filter(Boolean).join('\n');

function etatsDeCommande(etat) {
  if (etat === 'methodes')
    return `  const quantite = yield* state('quantite', 1, function* ({ update }) {
    yield* craftMethod('plus', () => update((n) => n + 1));
    yield* craftMethod('moins', () => update((n) => Math.max(0, n - 1)));
  });
  const ouverte = yield* state('ouverte', false, function* ({ update }) {
    yield* craftMethod('basculer', () => update((o) => !o));
  });`;
  if (etat === 'insertion')
    return `  const quantite = yield* state('quantite', 1, function* () {});
  const ouverte = yield* state('ouverte', false, function* () {});`;
  if (etat === 'nu')
    return `  const quantite = yield* state('quantite', 1);
  const ouverte = yield* state('ouverte', false);`;
  return '';
}

function etatDArticle(etat) {
  if (etat === 'methodes')
    return `  const vu = yield* state('vu', 0, function* ({ update }) {
    yield* craftMethod('voir', () => update((n) => n + 1));
  });`;
  if (etat === 'insertion')
    return `  const vu = yield* state('vu', 0, function* () {});`;
  if (etat === 'nu') return `  const vu = yield* state('vu', 0);`;
  return '';
}

/** Le clic d'un bouton ; sans méthodes, il est écouté et ne fait rien. */
function clic(options, corps) {
  if (options.ecouteurs === false) return '';
  const agit = options.etat === 'methodes' ? ` ${corps} ` : '';
  return `\n      *click() {${agit}},`;
}

function ligneCommande(o) {
  const etat = o.etat !== undefined;
  const liaison = o.liaisons !== false;
  const client = liaison
    ? `function* () {
      return (yield* commande()).client;
    }`
    : 'c.client';
  const quantite = liaison
    ? `function* () {
      return ${etat ? 'String(yield* quantite())' : "'1'"};
    }`
    : "'1'";
  const deplie = liaison
    ? `function* () {
        return ${etat ? "(yield* ouverte()) ? 'true' : 'false'" : "'false'"};
      }`
    : "'false'";
  const expedier =
    o.ecouteurs === false
      ? ''
      : `\n      *click() {
        yield* Commandes.expediees.expedier();
      },`;
  const detail =
    o.ifNode === false
      ? ''
      : `    ifNode('ouverte', ${
          etat
            ? 'ouverte'
            : `function* () {
      return false;
    }`
        }, () =>
      p({ class: 'detail' }, function* () {
        const c = yield* commande();
        return \`\${c.article}, \${${etat ? '(yield* quantite())' : '1'} * c.prix} €\`;
      }),
    ),`;
  return lignes(
    etatsDeCommande(o.etat),
    o.plus && `  ${o.plus}`,
    !liaison && '  const c = craftUse(commande());',
    `  return li({ class: 'ligne' }, [
    strong({}, ${client}),
    button('moins', { type: 'button',${clic(o, 'yield* quantite.moins();')} }, '−'),
    span({ class: 'quantite' }, ${quantite}),
    button('plus', { type: 'button',${clic(o, 'yield* quantite.plus();')} }, '+'),
    button('details', {
      type: 'button',
      'aria-expanded': ${deplie},${clic(o, 'yield* ouverte.basculer();')}
    }, 'Détails'),
    button('expedier', { type: 'button',${expedier} }, 'Expédier'),`,
    detail,
    '  ]);',
  );
}

function ligneArticle(o) {
  const liaison = o.liaisons !== false;
  const texte = liaison
    ? `function* () {
      return yield* article();
    }`
    : 'craftUse(article())';
  const vus = liaison
    ? `function* () {
      return ${o.etat !== undefined ? '`vu ${yield* vu()}`' : "'vu 0'"};
    }`
    : "'vu 0'";
  return lignes(
    etatDArticle(o.etat),
    o.plus && `  ${o.plus}`,
    `  return li({}, [
    span({}, ${texte}),
    button('voir', { type: 'button',${clic(o, 'yield* vu.voir();')} }, ${vus}),
  ]);`,
  );
}

function composant(o, nom, argument, corps) {
  if (o.composant === false)
    return `const ${nom} = ({ ${argument} }) => {\n${corps}\n};\n`;
  const fabrique = o.corpsSimple
    ? `({ ${argument} }) =>`
    : `function* ({ ${argument} })`;
  const fourni = o.service
    ? '.pipe(withProviders(() => [provideLigne()]))'
    : '';
  return `const ${nom} = craftComponent('${nom}', ${fabrique} {\n${corps}\n})${fourni};\n`;
}

const SERVICE = `const { Ligne, provideLigne } = craftService(
  { name: 'ligne', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('rang', 1);
  },
);

`;

/** Le source complet de la page pour une variante. */
export function sourceDe(nom) {
  const o = VARIANTES[nom.replace(/^page-/, '')];
  if (!o) throw new Error(`Variante de page inconnue : ${nom}`);
  let source = readFileSync(ORIGINE, 'utf8');
  const remplacer = (debut, fin, texte) => {
    const i = source.indexOf(debut);
    const j = source.indexOf(fin);
    if (i < 0 || j < i) throw new Error(`Repère absent : ${debut} … ${fin}`);
    source = source.slice(0, i) + texte + '\n' + source.slice(j);
  };
  remplacer(
    'const LigneCommande =',
    'const FILTRES =',
    (o.service ? SERVICE : '') +
      composant(o, 'LigneCommande', 'commande', ligneCommande(o)),
  );
  remplacer(
    'const LigneArticle =',
    'const PageBrouillon =',
    composant(o, 'LigneArticle', 'article', ligneArticle(o)),
  );
  const imports = 'craftAppConfig, craftAwait,';
  if (!source.includes(imports)) throw new Error('Import non reconnu');
  return source.replace(
    imports,
    'craftAppConfig, craftExpose, craftUse, craftAwait,',
  );
}

/** Écrit le source d'une variante sous `tmp/coeur/pages/` et rend son chemin. */
export function ecrireSource(nom) {
  const dossier = join(repo, 'tmp/coeur/pages');
  mkdirSync(dossier, { recursive: true });
  const fichier = join(dossier, `${nom}.ts`);
  writeFileSync(fichier, sourceDe(nom));
  return fichier;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const nom of Object.keys(VARIANTES)) console.log(ecrireSource(nom));
}
