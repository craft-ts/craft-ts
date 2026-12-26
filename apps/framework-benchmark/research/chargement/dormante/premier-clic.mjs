// Série 2 : le premier clic jusqu'au DOM à jour, fichiers déjà en cache, CPU non
// ralenti, référence déjà démarrée contre page dormante.
//
//   node apps/framework-benchmark/research/chargement/dormante/premier-clic.mjs \
//     --sortie tmp/chargement/c2-clic.json [--repetitions 31]
import { writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import {
  ARGUMENTS_CHROMIUM,
  DOSSIERS,
  ROUTES,
  ecouterErreurs,
  servir,
} from './commun.mjs';

const { values: options } = parseArgs({
  options: {
    repetitions: { type: 'string', default: '31' },
    sortie: { type: 'string', default: 'tmp/chargement/c2-clic.json' },
  },
});
const REPETITIONS = Number(options.repetitions);
const VARIANTES = ['ref', 'dormante'];

const exiger = (condition, message) => {
  if (!condition) throw new Error(message);
};

const serveurs = {};
for (const v of VARIANTES)
  serveurs[v] = await servir(DOSSIERS[v], { cache: true });
// Sans `--single-threaded` : l'utilisateur a plusieurs fils.
const navigateur = await chromium.launch({ args: ARGUMENTS_CHROMIUM });
const loadavgDebut = loadavg();

/** Une page neuve du contexte, un clic réel, et le temps jusqu'à l'état attendu. */
async function visite(contexte, variante, route) {
  const r = ROUTES[route];
  const page = await contexte.newPage();
  const erreurs = ecouterErreurs(page);
  await page.goto(serveurs[variante].url + route, { waitUntil: 'load' });
  await page.waitForSelector(r.present);
  await page.locator(r.bouton).scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await page.evaluate((fini) => {
    // `fini` est une expression : la page ne lui donne aucune entrée extérieure.
    const atteint = new Function(`return ${fini};`);
    if (atteint()) throw new Error('état attendu déjà vrai avant le clic');
    window.__clic = new Promise((resoudre) => {
      let debut;
      addEventListener('pointerdown', (e) => (debut = e.timeStamp), {
        capture: true,
        once: true,
      });
      new MutationObserver((_, observateur) => {
        if (!atteint()) return;
        observateur.disconnect();
        const dom = performance.now() - debut;
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resoudre({ dom, deuxImages: performance.now() - debut }),
          ),
        );
      }).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    });
  }, r.fini);
  const boite = await page.locator(r.bouton).boundingBox();
  // Appui et relâchement sans délai : cas défavorable pour la page dormante.
  await page.mouse.click(boite.x + boite.width / 2, boite.y + boite.height / 2);
  const temps = await page.evaluate(() =>
    Promise.race([
      window.__clic,
      new Promise((_, rejeter) =>
        setTimeout(() => rejeter(new Error('état jamais atteint')), 5000),
      ),
    ]),
  );
  const etat = await page.evaluate(() => ({
    divergences: window.__divergences,
    reveil: window.__reveilMs,
    js: performance
      .getEntriesByType('resource')
      .filter((e) => /\/assets\/.*\.js$/.test(e.name))
      .map((e) => [new URL(e.name).pathname, e.transferSize]),
  }));
  await page.close();
  exiger(erreurs.length === 0, `${variante} ${route} : ${erreurs.join(' | ')}`);
  if (variante === 'dormante')
    exiger(
      Array.isArray(etat.divergences) && etat.divergences.length === 0,
      `${route} : réveil absent ou divergent : ${etat.divergences}`,
    );
  return { ...temps, reveil: etat.reveil, js: etat.js };
}

const resume = (valeurs) => {
  const t = [...valeurs].sort((a, b) => a - b);
  const m = t.length >> 1;
  return {
    mediane: t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2,
    min: t[0],
    max: t.at(-1),
  };
};

const routes = {};
for (const route of Object.keys(ROUTES)) {
  const contextes = {};
  for (const v of VARIANTES) {
    contextes[v] = await navigateur.newContext({
      viewport: { width: 1280, height: 720 },
    });
    // Visite d'amorçage, non comptée.
    await visite(contextes[v], v, route);
  }
  const bruts = { ref: [], dormante: [] };
  const demandesAvant = Object.fromEntries(
    VARIANTES.map((v) => [v, serveurs[v].demandes.length]),
  );
  for (let i = 0; i < REPETITIONS; i++) {
    for (const v of i % 2 ? [...VARIANTES].reverse() : VARIANTES) {
      const mesure = await visite(contextes[v], v, route);
      exiger(mesure.js.length > 0, `${v} ${route} : aucun JS relevé`);
      const transferes = mesure.js.filter(([, taille]) => taille !== 0);
      exiger(
        transferes.length === 0,
        `${v} ${route} : JS hors cache : ${transferes.map(([n]) => n)}`,
      );
      bruts[v].push({ ...mesure, js: mesure.js.length });
    }
  }
  for (const v of VARIANTES) {
    const demandes = serveurs[v].demandes
      .slice(demandesAvant[v])
      .filter((p) => p.endsWith('.js'));
    exiger(
      demandes.length === 0,
      `${v} : JS redemandé au serveur : ${demandes}`,
    );
    await contextes[v].close();
  }
  routes[route] = Object.fromEntries(
    VARIANTES.map((v) => [
      v,
      {
        dom: resume(bruts[v].map((b) => b.dom)),
        deuxImages: resume(bruts[v].map((b) => b.deuxImages)),
        ...(v === 'dormante'
          ? { reveil: resume(bruts[v].map((b) => b.reveil)) }
          : {}),
        bruts: bruts[v],
      },
    ]),
  );
  for (const v of VARIANTES)
    console.log(
      route,
      v,
      JSON.stringify({
        dom: routes[route][v].dom,
        deuxImages: routes[route][v].deuxImages,
        reveil: routes[route][v].reveil,
      }),
    );
}

await navigateur.close();
for (const s of Object.values(serveurs)) {
  exiger(s.manquants.length === 0, `404 : ${s.manquants}`);
  s.fermer();
}
writeFileSync(
  options.sortie,
  JSON.stringify(
    {
      date: new Date().toISOString(),
      repetitions: REPETITIONS,
      loadavg: { debut: loadavgDebut, fin: loadavg() },
      routes,
    },
    null,
    2,
  ),
);
process.exit(0);
