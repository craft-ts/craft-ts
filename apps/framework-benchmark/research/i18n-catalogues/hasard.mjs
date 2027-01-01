#!/usr/bin/env node
// Sonde I0, la preuve par tirage : des modules TypeScript de 20 gabarits tirés au
// hasard, évalués tels quels et réécrits, messages et ordre d'évaluation
// comparés. Aucun temps.
//
//   GRAINES=1,77 MODULES=2000 node \
//     apps/framework-benchmark/research/i18n-catalogues/hasard.mjs
//
// SABOTAGE=1 : témoin négatif. L'espace final d'un texte réécrit est retiré ; le
// script doit finir en code 1.
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { parseSync, Visitor } from 'vite';
import { preparerRacine } from './commun.mjs';

const GRAINES = (process.env.GRAINES ?? '1,77').split(',').map(Number);
const MODULES = Number(process.env.MODULES ?? 2000);
const SABOTAGE = Boolean(process.env.SABOTAGE);

// Des morceaux de texte : échappements, fins de ligne, demi-codets, délimiteurs.
const BOUTS = [
  'a',
  'é',
  '😀',
  ' ',
  ' ',
  '\n',
  '\r\n',
  '\r',
  '\\\n',
  '\\\r\n',
  '\u2028',
  '\u2029',
  '\\n',
  '\\t',
  '\\\\',
  '\\`',
  '\\${',
  '$',
  '$$',
  '{',
  '}',
  '\\0',
  '\\x41',
  '\\u0041',
  '\\u{1F600}',
  '\\uD83D',
  '\\uDE00',
  '\\uD800',
  '\uFFFD',
  '\\uFFFD',
  '\\x5c',
  '\\u005c',
  '"',
  "'",
  '\\"',
  '//',
  '/*',
  '*/',
  '</script>',
  '<!--',
  '%{',
  'msg',
  '\\a',
  '\0',
  '\t',
  '[',
  '])',
  '\uFEFF',
  '\\v',
];
// Une barre devant un vrai U+FFFD trompe l'analyseur de Vite après un
// demi-codet : texte faux, exception ou arrêt du processus. Un module qui la
// contient doit rester entier, et ne doit pas lui être donné.
const PIEGE = '\\\uFFFD';
// Seule une balise peut les recevoir : le gabarit reste tel quel.
const MAUVAIS = ['\\u', '\\x4', '\\u{110000}', '\\1', '\\08'];

function generateur(graine) {
  let etat = graine;
  const tirer = () => {
    etat = (etat + 0x6d2b79f5) | 0;
    let t = Math.imul(etat ^ (etat >>> 15), 1 | etat);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const parmi = (liste) => liste[Math.floor(tirer() * liste.length)];
  const plusieurs = (max, f) =>
    Array.from({ length: Math.floor(tirer() * (max + 1)) }, f);
  let nom = 'msg';
  const texte = (bons = false) => {
    const bouts = plusieurs(5, () => {
      if (tirer() < 0.001) return PIEGE;
      return !bons && tirer() < 0.02 ? parmi(MAUVAIS) : parmi(BOUTS);
    });
    // Un `$` avant un `{` ouvrirait un jeton.
    return bouts
      .map((bout, i) =>
        /^\$+$/.test(bout) &&
        (i + 1 === bouts.length || /^[{$]/.test(bouts[i + 1]))
          ? `${bout}.`
          : bout,
      )
      .join('');
  };
  const gabarit = (profondeur) =>
    `${nom}${parmi(['', '', '', ' ', '/*c*/', '\n', '<any>'])}\`${texte()}` +
    plusieurs(
      3,
      () =>
        `\${${parmi(['', ' ', '\n', '/* } */', ' // `\n'])}` +
        `${jeton(profondeur + 1)}${parmi(['', ' ', ' // }\n'])}}${texte()}`,
    ).join('') +
    '`';
  const jeton = (profondeur) => {
    const simple = () => parmi(['t1', 't2', 'undefined', 'null', '0', "'s'"]);
    if (profondeur > 3) return simple();
    return parmi([
      simple,
      simple,
      simple,
      () => `${simple()}, ${simple()}`,
      () => `id(${gabarit(profondeur)})`,
      () => `(() => ${gabarit(profondeur)})()`,
      () => 't1 as any',
      () => 't1!',
      () => `\`x\${${simple()}}\``,
      () => `{ k: ${gabarit(profondeur)} }.k`,
      () => `t1 ? ${gabarit(profondeur)} : t2`,
      () => `id([${gabarit(profondeur)}, ...[${simple()}]])`,
      () => `trace(${simple()})`,
      () => `tag\`${texte(true)}\``,
    ])();
  };
  return () => {
    nom = parmi(['msg', 'msg', 'm', '$msg', 'мsg']);
    const local = nom === 'msg' ? '' : ` as ${nom}`;
    const gabarits = Array.from({ length: 20 }, () => gabarit(0));
    return {
      nom,
      source:
        `import { msg${local} } from '@craft-ts/i18n';${parmi(['\n', '\r\n'])}` +
        "const journal: unknown[] = []; const t1 = { name: 't1' }, t2 = { name: 't2' };\n" +
        'const id = (x: any) => x; const trace = (x) => (journal.push(x), x);\n' +
        'const tag = (s, ...v) => [...s, ...s.raw, ...v];\n' +
        `export const r = [${gabarits.join(',\n')}, journal];\n`,
    };
  };
}

/**
 * Les gabarits de la balise `nom` que le module contient. `valides` : ceux dont
 * tous les textes existent, qu'une réécriture n'a aucune raison de laisser.
 */
function compter(code, nom) {
  let total = 0;
  let valides = 0;
  new Visitor({
    TaggedTemplateExpression: ({ tag, quasi }) => {
      if (tag.name !== nom) return;
      total += 1;
      if (quasi.quasis.every((q) => typeof q.value.cooked === 'string'))
        valides += 1;
    },
  }).visit(parseSync('tirage.ts', code, { astType: 'ts' }).program);
  return { total, valides };
}

const racine = await preparerRacine();
try {
  const { rewriteMessages } = await import(
    pathToFileURL(join(racine.i18n, 'plugin/rewrite.ts')).href
  );
  const bibliotheque = pathToFileURL(join(racine.i18n, 'lib/i18n.ts')).href;
  const evaluer = async (code) => {
    const js = stripTypeScriptTypes(code).replace(
      "'@craft-ts/i18n'",
      JSON.stringify(bibliotheque),
    );
    const url = `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`;
    return (await import(url)).r;
  };
  let sabotes = 0;
  const saboter = (code) =>
    code.replace(/(\[|, )("(?:[^"\\]|\\.)*?) "(?=[,\]])/, (_, avant, texte) => {
      sabotes += 1;
      return `${avant}${texte}"`;
    });

  for (const graine of GRAINES) {
    const suivant = generateur(graine);
    const total = { gabarits: 0, reecrits: 0, laisses: 0, sansRaison: 0 };
    let differences = 0;
    let entiers = 0;
    let piegesTouches = 0;
    for (let k = 0; k < MODULES; k++) {
      const { nom, source } = suivant();
      const sortie = rewriteMessages(source, '/tirage.ts');
      const ecrit = sortie?.code ?? source;
      if (source.includes(PIEGE)) {
        entiers += 1;
        if (sortie) piegesTouches += 1;
        continue;
      }
      const avant = compter(source, nom);
      const apres = compter(ecrit, nom);
      total.gabarits += avant.total;
      total.reecrits += avant.total - apres.total;
      total.laisses += apres.total;
      total.sansRaison += apres.valides;
      const attendu = await evaluer(source);
      const obtenu = await evaluer(SABOTAGE ? saboter(ecrit) : ecrit);
      if (!isDeepStrictEqual(attendu, obtenu)) {
        differences += 1;
        if (differences < 4)
          console.log(
            `différence, module ${k} : ${JSON.stringify(source).slice(0, 300)}`,
          );
      }
    }
    console.log(
      `graine ${graine} : ${MODULES} modules, ${total.gabarits} gabarits, ` +
        `${total.reecrits} réécrits, ${total.laisses} laissés tels quels ` +
        `(dont ${total.sansRaison} sans échappement invalide), ` +
        `${differences} modules différents ; ` +
        `${entiers} modules à barre devant U+FFFD, non comptés ci-dessus, ` +
        `dont ${piegesTouches} réécrits à tort`,
    );
    if (differences || total.sansRaison || piegesTouches) process.exitCode = 1;
  }
  if (SABOTAGE) console.log(`témoin négatif : ${sabotes} textes sabotés`);
} finally {
  await racine.nettoyer();
}
