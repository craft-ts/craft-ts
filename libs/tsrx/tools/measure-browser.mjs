// Critère E : la page `.tsrx` dans un vrai navigateur, comparée à la même
// section écrite en hyperscript sur `/loading-lab`.
// Usage : node libs/tsrx/tools/measure-browser.mjs http://localhost:4500 [--hmr]
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.argv[2];
const browser = await chromium.launch();
const problems = [];
const page = await browser.newPage();
page.on('console', (message) => {
  if (['error', 'warning'].includes(message.type()))
    problems.push(`${message.type()}: ${message.text()}`);
});
page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));

const section = () =>
  page
    .locator('section')
    .filter({ has: page.locator('[data-craft-name="refreshRecentOrders"]') })
    .last();
const ship = (id) =>
  section().locator(`[aria-label="Expédier la commande ${id}"]`);
const rows = () => section().locator('li');
const loaded = () => ship(4821).waitFor();

await page.goto(`${base}/loading-lab`);
await loaded();
const expected = await section().evaluate((node) => node.outerHTML);
// Les messages que la page hyperscript produit déjà : la ligne de base.
const baseline = problems.splice(0);
console.log(
  `console de /loading-lab (hyperscript) : ${baseline.length} message(s)`,
);
for (const problem of baseline) console.log(`  ${problem.slice(0, 160)}`);

await page.goto(`${base}/tsrx-orders`);
await section().getByText('Chargement des commandes…').waitFor();
console.log('chargement affiché');
await loaded();
const actual = await section().evaluate((node) => node.outerHTML);
console.log(`lignes : ${await rows().count()}`);
// Deux écarts viennent de l'emplacement et non de l'écriture : le niveau des
// titres, et la racine que la route ajoute à `data-craft-root`.
const level = (html) =>
  html
    // Le nom du composant de la copie, différent parce qu'il doit être unique.
    .replaceAll('loadingOrdersTsrx', 'loadingOrders')
    .replace(/<(\/?)h[1-6]\b/g, '<$1h')
    .replaceAll('data-craft-root="CraftRouterOutlet ', 'data-craft-root="');
console.log(
  `DOM identique à l'hyperscript (hors niveau de titre et racine de route) : ${level(actual) === level(expected)} (${actual.length} / ${expected.length} caractères)`,
);
await page.screenshot({ path: 'tmp/tsrx-orders.png', fullPage: true });

const first = rows().nth(0);
const second = rows().nth(1);
await ship(4821).click();
await first.getByText('Expédition en cours…').waitFor();
await ship(4820).click();
await second.getByText('Expédition en cours…').waitFor();
await first.getByText('Transporteur indisponible').waitFor();
await second.getByText('Expédiée').waitFor();
console.log('clic « Expédier » : une ligne refusée, l’autre expédiée');
await ship(4821).click();
await first.getByText('Expédiée').waitFor();
console.log('second essai : la ligne refusée est expédiée');
await first.evaluate((node) => (node.dataset.probe = 'kept'));
await section().locator('[data-craft-name="refreshRecentOrders"]').click();
await section().getByText('Actualisation…').waitFor();
await section().getByText('Actualisation…').waitFor({ state: 'detached' });
console.log(
  `clic « Actualiser » : ligne conservée dans le DOM : ${(await rows().nth(0).getAttribute('data-probe')) === 'kept'}`,
);

// Sans recharger : les deux pages cohabitent dans la même application.
const before = problems.length;
for (const name of ['Loading Lab', 'Commandes (.tsrx)']) {
  await page.locator('[data-testid="nav-toggle"]').click();
  await page.locator('[data-testid="nav-link"]', { hasText: name }).click();
  await page.waitForURL(name === 'Loading Lab' ? /loading-lab/ : /tsrx-orders/);
  await loaded();
}
console.log(
  `navigation /loading-lab → /tsrx-orders sans recharger : ${problems.length - before} nouveau(x) message(s)`,
);
for (const problem of problems.slice(before))
  console.log(`  ${problem.slice(0, 160)}`);

if (process.argv.includes('--hmr')) {
  const file = 'apps/demo/src/app/examples/tsrx/loading-orders-tsrx.tsrx';
  const original = readFileSync(file, 'utf8');
  try {
    writeFileSync(
      file,
      original.replace('Commandes récentes', 'Commandes modifiées'),
    );
    await page.getByText('Commandes modifiées').waitFor();
    console.log('modification du .tsrx : page mise à jour');
    writeFileSync(file, original.replace('</ul>', '</ol>'));
    const overlay = page.locator('vite-error-overlay');
    await overlay.waitFor({ state: 'attached' });
    console.log(
      `erreur de syntaxe : ${(await overlay.evaluate((node) => node.shadowRoot.textContent)).replace(/\s+/g, ' ').slice(0, 260)}`,
    );
    problems.length = 0;
  } finally {
    writeFileSync(file, original);
  }
  await page.getByText('Commandes récentes').waitFor();
  console.log('fichier rétabli : page revenue');
}

console.log(
  `erreurs et avertissements de console sur /tsrx-orders : ${problems.length}`,
);
for (const problem of problems.slice(0, 15))
  console.log(`  ${problem.slice(0, 300)}`);
await browser.close();
