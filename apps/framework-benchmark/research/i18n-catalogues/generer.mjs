// Sonde I0 : des catalogues fabriqués. Mots inventés, graine fixe, aucun texte
// venu d'une application.
//
//   TEXTES=8000 LANGUES=2 OUTPUT=tmp/catalogues node \
//     apps/framework-benchmark/research/i18n-catalogues/generer.mjs
//
// `TEXTES` compte les gabarits `msg`, toutes langues réunies : c'est ce que V8
// range dans la liste du script.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOUTES = ['fr', 'en', 'es', 'nl'];

/** Les `nombre` premières langues ; `fr`, la langue active, est la première. */
export function langues(nombre) {
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > TOUTES.length)
    throw new Error(`LANGUES invalide : ${nombre}`);
  return TOUTES.slice(0, nombre);
}

/** Générateur à graine (mulberry32). */
function hasard(graine) {
  let etat = graine;
  return () => {
    etat = (etat + 0x6d2b79f5) | 0;
    let t = Math.imul(etat ^ (etat >>> 15), 1 | etat);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYLLABES = 'ba cé di fo gu là mè ni po ru sa tè vi zo chu pra'.split(' ');

/**
 * Le module d'une langue : exactement `textes` gabarits `msg`. Groupes de 20
 * clés ; un texte sur cinq porte un jeton ; un pluriel par groupe (`fr` et `es`
 * exigent la catégorie `many`) ; des échappements, des textes sur deux lignes.
 */
export function catalogue(langue, textes) {
  const tirer = hasard(1 + TOUTES.indexOf(langue));
  const parmi = (liste) => liste[Math.floor(tirer() * liste.length)];
  const mot = () =>
    Array.from({ length: 1 + Math.floor(tirer() * 3) }, () =>
      parmi(SYLLABES),
    ).join('');
  const phrase = () =>
    Array.from({ length: 2 + Math.floor(tirer() * 8) }, mot).join(' ');
  /** Des morceaux qu'un catalogue écrit : échappements, guillemets, balises. */
  const orne = () =>
    parmi([
      '',
      '',
      '',
      ' « ' + mot() + ' »',
      " d'" + mot(),
      ' \\`' + mot() + '\\`',
      ' \\${' + mot() + '}',
      '\\n' + mot(),
      '\n' + mot(),
      ' <b>' + mot() + '</b>',
      ' \\u00a0:',
    ]);
  const pluriels = langue === 'fr' || langue === 'es';
  const gabaritsDuPluriel = pluriels ? 3 : 2;

  let source =
    "import { defineCatalog, defineLocale, msg, number, plural } from '@craft-ts/i18n';\n" +
    "const nb = number('nb');\n" +
    `export const ${langue} = defineLocale('${langue}', defineCatalog({\n`;
  let ecrits = 0;
  for (let groupe = 0; ecrits < textes; groupe++) {
    source += `  g${groupe}: {\n`;
    for (let cle = 0; cle < 20 && ecrits < textes; cle++) {
      const numero = ecrits;
      if (cle === 19 && textes - ecrits >= gabaritsDuPluriel) {
        source +=
          `    p${numero}: plural(nb, {\n` +
          `      one: msg\`${langue} ${numero} ${mot()} \${nb}\`,\n` +
          (pluriels
            ? `      many: msg\`${langue} ${numero} ${mot()} \${nb}\`,\n`
            : '') +
          `      other: msg\`${langue} ${numero} ${phrase()} \${nb} !\`,\n` +
          '    }),\n';
        ecrits += gabaritsDuPluriel;
        continue;
      }
      source +=
        cle % 5
          ? `    t${numero}: msg\`${langue} ${numero} ${phrase()}${orne()}\`,\n`
          : `    t${numero}: msg\`${langue} ${numero} ${mot()} \${nb} ${phrase()}\`,\n`;
      ecrits += 1;
    }
    source += '  },\n';
  }
  return source + '}));\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const textes = Number(process.env.TEXTES ?? 2000);
  const nombre = Number(process.env.LANGUES ?? 1);
  const sortie = resolve(process.env.OUTPUT ?? 'tmp/i18n-catalogues');
  if (!Number.isInteger(textes / nombre) || textes < 1)
    throw new Error(`TEXTES=${textes} ne se partage pas en ${nombre}.`);
  mkdirSync(sortie, { recursive: true });
  for (const langue of langues(nombre)) {
    const fichier = join(sortie, `${langue}.ts`);
    if (existsSync(fichier)) throw new Error(`${fichier} existe déjà.`);
    writeFileSync(fichier, catalogue(langue, textes / nombre));
    console.log(fichier);
  }
}
