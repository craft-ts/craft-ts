// Compte les instances montées par nom de composant : page de référence (1 735) puis chaque route d'apps/demo.
import { chromium } from '@playwright/test';
import { build, preview } from 'vite';
import { resolve, join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
const racine = resolve('tmp/perf-lab/roots/w1-avant');
const compteur = {
  name: 'compteur',
  enforce: 'pre',
  transform(code, id) {
    if (!id.split('?')[0].endsWith('/interpreter/component-rendered-node.ts'))
      return null;
    const out = code.replace(
      '    this.component = component;\n',
      '    this.component = component;\n    ((globalThis as any).__noms ??= []).push((component as any)[CRAFT_COMPONENT].name);\n',
    );
    if (out === code) throw new Error('compteur non posé');
    return { code: out, map: null };
  },
};
const app = join(racine, 'apps/demo'),
  outDir = resolve('tmp/perf-lab/plancher/instances-dist');
process.chdir(racine);
if (!process.env.SANS_BUILD)
  await build({
    configFile: join(app, 'vite.config.ts'),
    logLevel: 'error',
    plugins: [compteur],
    cacheDir: resolve(racine, '.vite-demo'),
    build: { outDir, emptyOutDir: true, minify: false },
  });
const s = await preview({
  configFile: join(app, 'vite.config.ts'),
  logLevel: 'error',
  build: { outDir },
  preview: { port: 0 },
});
const url = `http://localhost:${s.httpServer.address().port}`;
const routes = [
  ...readFileSync(join(app, 'src/app/app.routes.ts'), 'utf8').matchAll(
    /(?:craftRoute\('|path: ')([^']*)'/g,
  ),
].map((m) => '/' + m[1].replace(':teamId', 'craft'));
const browser = await chromium.launch();
const res = {};
for (const r of [...new Set(routes)]) {
  const page = await browser.newPage();
  const err = [];
  page.on('pageerror', (e) => err.push(e.message.slice(0, 120)));
  await page.goto(url + r);
  await page.waitForTimeout(1200);
  res[r] = await page.evaluate(() => globalThis.__noms ?? []);
  console.log(r, res[r].length, err[0] ?? '');
  await page.close();
}
await browser.close();
await new Promise((d) => s.httpServer.close(d));
writeFileSync(resolve(outDir, '../instances-demo.json'), JSON.stringify(res));
