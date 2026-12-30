#!/usr/bin/env node
// Règle 8, pour le coordinateur, à lancer seul sur la machine : les temps de la
// page « Commandes » en complet, rapide et rapide-copie (A/A), constructions
// minifiées, avec et sans enregistrement (`?sonde=1`).
//   PASSES=15 N=200 NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=... node \
//     apps/framework-benchmark/research/enregistrement/e1/mesure.mjs
// Écrit `brut.json` et `medianes.json` sous `OUTPUT`
// (`tmp/enregistrement/e1/mesure`). Trois temps, mise en page forcée comprise :
// - demarrage : de la fin du chargement du script à la liste affichée ;
// - brouillon : du clic à la seconde route affichée ;
// - retour : du clic à la liste de nouveau affichée.
// La requête reçoit une réponse immédiate : `fetch` est remplacé.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { requireProduction } from '../../../production-only.mjs';
import { commandes, construire, fermerServeurs, repo, tmp } from './commun.mjs';

requireProduction();
const PASSES = Number(process.env.PASSES ?? 15);
const N = Number(process.env.N ?? 200);
const output = resolve(repo, process.env.OUTPUT ?? join(tmp, 'mesure'));
await mkdir(output, { recursive: true });
const lignes = N > 0 ? N : 4;
const articles = N > 0 ? N : 3;

/** Dans la page, avant l'application. */
function preparerPage({ jeux, lignes }) {
  window.fetch = async (input) => {
    const url = new URL(
      input instanceof Request ? input.url : input,
      location.href,
    );
    return new Response(jeux[url.searchParams.get('etat')], {
      headers: { 'content-type': 'application/json' },
    });
  };
  /** L'heure où `pret()` devient vrai après `agir()`, mise en page forcée. */
  window.__quand = (pret, agir = () => undefined) =>
    new Promise((done) => {
      const observer = new MutationObserver(() => finir());
      const finir = () => {
        if (!pret()) return false;
        observer.disconnect();
        // La lecture force la mise en page avant l'heure.
        const hauteur = document.body.offsetHeight;
        done(performance.now() + hauteur * 0);
        return true;
      };
      observer.observe(document, { childList: true, subtree: true });
      agir();
      finir();
    });
  window.__liste = window.__quand(
    () => document.getElementsByClassName('ligne').length === lignes,
  );
}

const browser = await chromium.launch();
async function relever(variante, sonde) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(30_000);
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(preparerPage, {
    jeux: {
      ouvertes: JSON.stringify(commandes('ouvertes', N)),
      closes: JSON.stringify(commandes('closes', N)),
    },
    lignes,
  });
  await page.goto(`${variante.url}?n=${N}${sonde ? '&sonde=1' : ''}`);
  const temps = await page.evaluate(
    async ({ lignes, articles }) => {
      const affichee = await window.__liste;
      const script = performance
        .getEntriesByType('resource')
        .find((entry) => entry.name.endsWith('.js'));
      const clic = (nom) => () =>
        document.querySelector(`[data-craft-name="${nom}"]`).click();
      // Entre deux temps, le navigateur peint.
      const peint = () =>
        new Promise((done) =>
          requestAnimationFrame(() => setTimeout(done, 50)),
        );
      const duree = async (pret, agir) => {
        await peint();
        const debut = performance.now();
        return (await window.__quand(pret, agir)) - debut;
      };
      return {
        demarrage: affichee - script.responseEnd,
        brouillon: await duree(
          () => document.querySelectorAll('.brouillon li').length === articles,
          clic('nav-brouillon'),
        ),
        retour: await duree(
          () =>
            !document.querySelector('.brouillon') &&
            document.getElementsByClassName('ligne').length === lignes,
          clic('nav-commandes'),
        ),
      };
    },
    { lignes, articles },
  );
  if (errors.length) throw new Error(`${variante.label} : ${errors[0]}`);
  await context.close();
  return temps;
}

const mediane = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

try {
  const variantes = [];
  for (const [label, mode] of [
    ['complet', 'complet'],
    ['rapide', 'rapide'],
    ['rapide-copie', 'rapide'],
  ])
    variantes.push(
      await construire(`mesure-${label}`, mode, [], { minify: true }),
    );
  const brut = [];
  for (let passe = 0; passe < PASSES; passe++) {
    const ordre = passe % 2 ? [...variantes].reverse() : variantes;
    for (const sonde of [false, true])
      for (const variante of ordre)
        brut.push({
          passe,
          variante: variante.label.replace('mesure-', ''),
          sonde,
          ...(await relever(variante, sonde)),
        });
    console.log(`passe ${passe + 1}/${PASSES}`);
  }
  const medianes = {};
  for (const sonde of [false, true])
    for (const { label } of variantes) {
      const nom = label.replace('mesure-', '');
      const rows = brut.filter((r) => r.variante === nom && r.sonde === sonde);
      medianes[`${nom}${sonde ? ' sonde' : ''}`] = Object.fromEntries(
        ['demarrage', 'brouillon', 'retour'].map((key) => [
          key,
          mediane(rows.map((r) => r[key])),
        ]),
      );
    }
  const entete = { passes: PASSES, n: N, navigateur: browser.version() };
  await writeFile(
    join(output, 'brut.json'),
    JSON.stringify({ ...entete, brut }, null, 2) + '\n',
  );
  await writeFile(
    join(output, 'medianes.json'),
    JSON.stringify({ ...entete, medianes }, null, 2) + '\n',
  );
  console.log(`écrit : ${output}`);
} finally {
  await browser.close();
  await fermerServeurs();
}
