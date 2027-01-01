#!/usr/bin/env node
// Sonde I0, les contrôles du banc. Aucun temps.
//
//   NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... node \
//     apps/framework-benchmark/research/i18n-catalogues/verif.mjs
//
// TEXTES, LANGUES : les cas contrôlés. Finit par « Aucun raté. » ou par la liste
// (code 1). N'écrit rien hors de la racine temporaire.
import { readFileSync, writeFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { parseSync, resolveConfig, Visitor } from 'vite';
import { requireProduction } from '../../production-only.mjs';
import {
  charger,
  construire,
  ecrireCas,
  estActive,
  preparerRacine,
  scripts,
  servir,
  VARIANTES,
} from './commun.mjs';

requireProduction();

const TEXTES = (process.env.TEXTES ?? '2000').split(',').map(Number);
const LANGUES = (process.env.LANGUES ?? '1,2,4').split(',').map(Number);
const rates = [];
const exiger = (condition, message) => {
  if (!condition) rates.push(message);
};

/** Les nœuds d'un morceau construit qu'un contrôle relit. */
function lireMorceau(code) {
  const lu = { balises: 0, cles: [], textes: [], jetons: [] };
  new Visitor({
    TaggedTemplateExpression: () => void (lu.balises += 1),
    Property: ({ key }) => {
      if (/^[tp]\d+$/.test(key.name)) lu.cles.push(key);
    },
    CallExpression: ({ arguments: [premier, ...suite] }) => {
      if (premier?.type !== 'ArrayExpression' || !suite.length) return;
      lu.textes.push(premier);
      lu.jetons.push(...suite);
    },
  }).visit(parseSync('morceau.js', code).program);
  return lu;
}

/** Relit la carte d'un morceau : où chaque repère renvoie dans les sources. */
function controlerCarte(dossierCas, sortie, nom, code, lu, qui) {
  const carte = new SourceMap(
    JSON.parse(readFileSync(join(sortie, `${nom}.map`), 'utf8')),
  );
  const debuts = [0];
  for (let i = code.indexOf('\n'); i !== -1; i = code.indexOf('\n', i + 1))
    debuts.push(i + 1);
  const sources = new Map();
  /** La source, à partir de l'endroit d'où vient la position `offset`. */
  const origine = (offset) => {
    const ligne = debuts.findLastIndex((debut) => debut <= offset);
    const entree = carte.findEntry(ligne, offset - debuts[ligne]);
    const fichier = entree.originalSource?.split('/').pop();
    if (!/^(fr|en|es|nl)\.ts$/.test(fichier ?? '')) return '';
    if (!sources.has(fichier))
      sources.set(
        fichier,
        readFileSync(join(dossierCas, fichier), 'utf8').split('\n'),
      );
    return sources
      .get(fichier)
      [entree.originalLine].slice(entree.originalColumn);
  };
  let faux = 0;
  for (const cle of lu.cles)
    if (!origine(cle.start).startsWith(cle.name)) faux += 1;
  // Le tableau écrit par le greffon renvoie à l'accent grave du gabarit.
  for (const texte of lu.textes)
    if (!origine(texte.start).startsWith('`')) faux += 1;
  for (const jeton of lu.jetons)
    if (!origine(jeton.start).startsWith('nb}')) faux += 1;
  const total = lu.cles.length + lu.textes.length + lu.jetons.length;
  exiger(
    !faux,
    `${qui} ${nom} : ${faux} positions fausses sur ${total} dans la carte`,
  );
  return total;
}

const racine = await preparerRacine();
const browser = await chromium.launch();
try {
  const noms = async (commande) =>
    (
      await resolveConfig(
        { configFile: false, plugins: [racine.craftI18n()] },
        commande,
      )
    ).plugins.map((greffon) => greffon.name);
  exiger(!(await noms('serve')).includes('craft-i18n'), 'greffon en « serve »');
  exiger(
    (await noms('build')).includes('craft-i18n'),
    'greffon absent en « build »',
  );

  for (const textes of TEXTES)
    for (const nombre of LANGUES) {
      const cas = await ecrireCas(racine, textes, nombre);
      const qui = `${textes} textes, ${nombre} langue(s)`;
      const empreintes = {};
      const constructions = {};
      let reperes = 0;
      for (const variante of VARIANTES) {
        const c = await construire(racine, cas, variante, { sourcemap: true });
        constructions[variante] = c;
        let balises = 0;
        for (const nom of scripts(c.sortie)) {
          const code = readFileSync(join(c.sortie, nom), 'utf8');
          const lu = lireMorceau(code);
          balises += lu.balises;
          if (
            variante.includes('greffon') &&
            (lu.cles.length || lu.textes.length)
          )
            reperes += controlerCarte(
              cas.dossier,
              c.sortie,
              nom,
              code,
              lu,
              `${qui} ${variante}`,
            );
        }
        const attendues = variante.includes('greffon') ? 0 : textes;
        exiger(
          balises === attendues,
          `${qui} ${variante} : ${balises} gabarits balisés, ${attendues} attendus`,
        );
        const serveur = await servir(c.sortie);
        try {
          const lu = await charger(browser, serveur.url, c.demandes, {
            lire: true,
          });
          empreintes[variante] = lu.empreinte;
          const langues = cas.liste.filter((l) =>
            serveur.demandes.includes(`/${l}.js`),
          );
          if (estActive(variante))
            exiger(
              langues.join() === 'fr',
              `${qui} ${variante} : langues demandées ${langues}, « fr » attendue`,
            );
        } finally {
          await serveur.fermer();
        }
      }
      const memes = (a, b) =>
        scripts(a).join() === scripts(b).join() &&
        scripts(a).every((nom) =>
          readFileSync(join(a, nom)).equals(readFileSync(join(b, nom))),
        );
      exiger(
        memes(constructions.balise.sortie, constructions.temoin.sortie),
        `${qui} : « temoin » diffère de « balise »`,
      );
      exiger(
        empreintes.greffon === empreintes.balise &&
          empreintes.temoin === empreintes.balise,
        `${qui} : catalogues différents avec le greffon`,
      );
      exiger(
        empreintes['active-greffon'] === empreintes.active,
        `${qui} : langue active différente avec le greffon`,
      );
      exiger(reperes > textes, `${qui} : trop peu de repères lus (${reperes})`);

      // Témoin négatif : un texte changé doit changer l'empreinte.
      const source = join(cas.dossier, 'fr.ts');
      const avant = readFileSync(source, 'utf8');
      writeFileSync(source, avant.replace('msg`fr 1 ', 'msg`fr 1  '));
      const change = await construire(racine, cas, 'greffon');
      const serveur = await servir(change.sortie);
      try {
        const lu = await charger(browser, serveur.url, change.demandes, {
          lire: true,
        });
        exiger(
          lu.empreinte !== empreintes.greffon,
          `${qui} : témoin négatif sans effet (texte changé non vu)`,
        );
      } finally {
        await serveur.fermer();
      }
      console.log(
        `${qui} : empreinte ${empreintes.balise.slice(0, 12)}, ${reperes} repères de carte relus`,
      );
    }
} finally {
  await browser.close();
  await racine.nettoyer();
}

if (rates.length) {
  console.log(`\n${rates.length} ratés :\n- ${rates.join('\n- ')}`);
  process.exitCode = 1;
} else console.log('\nAucun raté.');
