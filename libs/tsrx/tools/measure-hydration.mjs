// Rendu serveur puis hydratation dans un vrai navigateur, pour chaque page en
// `.tsrx` et, comme témoin, pour la même écrite en hyperscript.
// Usage, à la racine : node libs/tsrx/tools/measure-hydration.mjs [port]
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const port = Number(process.argv[2] ?? 4500);
const folder = resolve('libs/tsrx/tools/hydration');
const server = await createServer({
  configFile: resolve('apps/demo/vite.config.ts'),
  server: { port, strictPort: true },
  logLevel: 'error',
  // Le harnais est hors du tsconfig de la démo, qui porte les chemins.
  resolve: {
    alias: [
      {
        find: /^@craft-ts\/(core|component)$/,
        replacement: resolve('libs/$1/src/index.ts'),
      },
    ],
  },
  // Branché par un plugin : avant le repli de Vite sur `index.html`.
  plugins: [{ name: 'craft-hydrate', configureServer: serve }],
});
function serve(server) {
  server.middlewares.use(async (request, response, next) => {
    const name = /^\/__hydrate\/([a-z-]+)$/.exec(request.url ?? '')?.[1];
    if (!name) return next();
    try {
      const { render } = await server.ssrLoadModule(`${folder}/server.ts`);
      const html = await render(name);
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${name}</title></head><body data-page="${name}">${html}<script type="module" src="/@vite/client"></script><script type="module" src="/@fs${folder}/client.ts"></script></body></html>`,
      );
    } catch (error) {
      response.statusCode = 500;
      response.end(String(error.stack ?? error));
    }
  });
}
await server.listen();
const browser = await chromium.launch();

/** Une action après l'hydratation : elle prouve que les écouteurs sont posés. */
const interactions = {
  orders: async (page) => {
    await page.locator('[aria-label="Expédier la commande 4820"]').click();
    await page.locator('li').nth(1).getByText('Expédiée').waitFor();
    return '« Expédier » : la ligne passe à « Expédiée »';
  },
  tasks: async (page) => {
    const row = page.locator('li').first();
    await row.locator('[data-craft-name="task-note"]').fill('essai');
    await row.locator('[data-craft-name="task-start"]').click();
    await row
      .locator('[data-testid="task-step"]', { hasText: 'doing' })
      .waitFor();
    return `« Start » : ligne en « doing » ; les autres : ${await page.locator('[data-testid="task-step"]').allTextContents()}`;
  },
};

let failed = 0;
try {
  for (const name of [
    'orders-hyperscript',
    'orders-tsrx',
    'tasks-hyperscript',
    'tasks-tsrx',
  ]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const problems = [];
    let errors = 0;
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type()))
        problems.push(`${message.type()}: ${message.text()}`);
      if (message.type() === 'error') errors += 1;
    });
    page.on('pageerror', (error) => {
      problems.push(`pageerror: ${error.message}`);
      errors += 1;
    });
    try {
      const response = await page.goto(
        `http://localhost:${port}/__hydrate/${name}`,
      );
      if (!response.ok())
        throw new Error((await response.text()).slice(0, 600));
      await page.waitForFunction(() => 'hydration' in window);
      await page.waitForTimeout(2000);
      const state = await page.evaluate(() => window.hydration());
      const action = await interactions[name.split('-')[0]](page);
      const sound =
        state.kept === state.served &&
        state.mismatches.length === 0 &&
        errors === 0;
      if (!sound) failed += 1;
      console.log(
        `${name} : ${sound ? '' : 'ÉCHEC, '}${state.kept}/${state.served} éléments du serveur conservés, ${state.mismatches.length} désaccord(s), ${errors} erreur(s) et ${problems.length} message(s) de console ; ${action}`,
      );
      for (const line of [...state.mismatches, ...problems].slice(0, 5))
        console.log(`  ${line.slice(0, 240)}`);
    } catch (error) {
      failed += 1;
      console.log(`${name} : ÉCHEC ${error.message.slice(0, 400)}`);
      for (const line of problems.slice(0, 5))
        console.log(`  ${line.slice(0, 240)}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
