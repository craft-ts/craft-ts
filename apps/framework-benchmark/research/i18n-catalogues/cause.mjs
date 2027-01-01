#!/usr/bin/env node
// Sonde I0, la cause : le temps d'évaluation de gabarits balisés selon leur
// nombre, dans Chromium et dans Node. Rien ne vient de la bibliothèque : `msg`
// est ici une copie de quelques lignes.
//
//   PLAYWRIGHT_BROWSERS_PATH=... CHARGES=3 node \
//     apps/framework-benchmark/research/i18n-catalogues/cause.mjs
//
// TEXTES : la liste des tailles. Chaque case : le plus court de `CHARGES`
// essais, « Chromium / Node », en ms. Écrit `mesures/cause[-NOM].json` (dossier :
// `OUTPUT`) et ne remplace jamais un fichier.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const TEXTES = (process.env.TEXTES ?? '2000,4000,8000,16000,32000')
  .split(',')
  .map(Number);
const CHARGES = Number(process.env.CHARGES ?? 3);
const output = resolve(process.env.OUTPUT ?? join(here, 'mesures'));
const fichier = join(
  output,
  `cause${process.env.NOM ? `-${process.env.NOM}` : ''}.json`,
);
if (existsSync(fichier))
  throw new Error(`${fichier} existe déjà : changer NOM.`);

const MSG =
  'const msg=(s,...t)=>{const p=[];for(let i=0;i<s.length;i++){if(s[i])p.push(s[i]);if(t[i])p.push(t[i])}return p};' +
  'const autre=(s)=>s[0];';
const liste = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const objet = (n, f) => `{${liste(n, f).join(',')}}`;
const balise = (i) => `a${i}:msg\`texte numero ${i}\``;
const tableau = (i) => `a${i}:msg(["texte numero ${i}"])`;
const autreBalise = (i) => `a${i}:autre\`texte numero ${i}\``;
const groupes = (n, taille, f) =>
  liste(Math.ceil(n / taille), (g) =>
    objet(Math.min(taille, n - g * taille), (i) => f(g * taille + i)),
  );

/** Une forme rend les scripts à évaluer, dans l'ordre. */
const FORMES = {
  'balisé, 1 script, haut niveau': (n) => [
    MSG + `window.r=${objet(n, balise)}`,
  ],
  'balisé, 1 script, fonctions de 100': (n) => [
    MSG + `window.r=[${groupes(n, 100, balise).map((o) => `(()=>(${o}))()`)}]`,
  ],
  'balisé, 1 script, une fonction par gabarit': (n) => [
    MSG + `window.r=[${liste(n, (i) => `(()=>msg\`t ${i}\`)()`)}]`,
  ],
  'balisé, 4 scripts': (n) =>
    liste(4, () => `{${MSG}window.r=${objet(n / 4, balise)}}`),
  'balisé, scripts de 500': (n) =>
    liste(n / 500, () => `{${MSG}window.r=${objet(500, balise)}}`),
  'autre balise que msg, 1 script': (n) => [
    MSG + `window.r=${objet(n, autreBalise)}`,
  ],
  'moitié msg, moitié autre balise': (n) => [
    MSG + `window.r=${objet(n, (i) => (i % 2 ? autreBalise(i) : balise(i)))}`,
  ],
  'tableau msg(["…"]), 1 script': (n) => [
    MSG + `window.r=${objet(n, tableau)}`,
  ],
  'gabarit non balisé': (n) => [
    MSG + `window.r=${objet(n, (i) => `a${i}:\`texte ${i}\${window.z}\``)}`,
  ],
  'balisé, jamais appelé': (n) => [MSG + `window.r=()=>(${objet(n, balise)})`],
  'balisé, 1 seul site appelé n fois': (n) => [
    MSG + `window.r=[];for(let i=0;i<${n};i++)r.push(msg\`t \${i}\`)`,
  ],
  'balisé, 2e appel de la même fonction': (n) => [
    MSG + `window.f=()=>(${objet(n, balise)});f()`,
    'window.r=f()',
  ],
};
/** Le temps lu : tous les scripts, ou le dernier seul (2e appel). */
const dernierSeul = (nom) => nom.includes('2e appel');

function dansNode(sources, dernier) {
  const contexte = vm.createContext({});
  contexte.window = contexte;
  const debut = performance.now();
  let depuis = debut;
  for (const source of sources) {
    depuis = performance.now();
    new vm.Script(source).runInContext(contexte);
  }
  return performance.now() - (dernier ? depuis : debut);
}

const dansChromium = (page, sources, dernier) =>
  page.evaluate(
    ({ sources, dernier }) => {
      const debut = performance.now();
      let depuis = debut;
      for (const source of sources) {
        const script = document.createElement('script');
        script.textContent = source;
        depuis = performance.now();
        document.head.append(script);
      }
      return performance.now() - (dernier ? depuis : debut);
    },
    { sources, dernier },
  );

const browser = await chromium.launch();
const resultats = {};
try {
  console.log(
    `chromium ${browser.version()}, node ${process.version} (V8 ${process.versions.v8})`,
  );
  console.log(''.padEnd(46), TEXTES.join(' | '));
  for (const [nom, forme] of Object.entries(FORMES)) {
    resultats[nom] = {};
    for (const n of TEXTES) {
      const sources = forme(n);
      const dernier = dernierSeul(nom);
      const lus = { chromium: [], node: [] };
      for (let charge = 0; charge < CHARGES; charge++) {
        // Une page neuve à chaque essai : la liste des gabarits repart de zéro.
        const contexte = await browser.newContext();
        const page = await contexte.newPage();
        lus.chromium.push(await dansChromium(page, sources, dernier));
        await contexte.close();
        lus.node.push(dansNode(sources, dernier));
      }
      resultats[nom][n] = {
        chromium: Math.min(...lus.chromium),
        node: Math.min(...lus.node),
      };
    }
    console.log(
      nom.padEnd(46),
      Object.values(resultats[nom])
        .map((r) => `${r.chromium.toFixed(0)}/${r.node.toFixed(0)}`)
        .join(' | '),
    );
  }
  mkdirSync(output, { recursive: true });
  writeFileSync(
    fichier,
    JSON.stringify(
      { navigateur: browser.version(), charges: CHARGES, resultats },
      null,
      2,
    ) + '\n',
  );
  console.log(`\nÉcrit : ${fichier}`);
} finally {
  await browser.close();
}
