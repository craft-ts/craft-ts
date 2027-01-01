import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./no-awaited-navigation-in-load-children.cjs');
const plugin = require('./index.cjs');

/** The messages of the rule for each source, linted in one run. */
async function lint(sources: string[]) {
  const directory = await mkdtemp(join(tmpdir(), 'no-awaited-navigation-'));
  try {
    const files = sources.map((_, index) => `case-${index}.ts`);
    await Promise.all(
      files.map((file, index) =>
        writeFile(join(directory, file), sources[index] as string),
      ),
    );
    const linter = new RuleLinter({
      cwd: directory,
      plugins: { 'craft-ts': { rules: { rule } } },
      rules: { 'craft-ts/rule': 'error' },
    });
    const results = linter.lintFiles(files);
    return sources.map((source, index) => ({
      source,
      messages: results
        .filter((result) => result.filePath.endsWith(`/case-${index}.ts`))
        .flatMap((result) => result.messages.map(({ message }) => message)),
    }));
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
}

const prelude = `
import { CraftRouter, craftAwait, craftRoutes } from '@craft-ts/core';
`;

/** A route whose `loadChildren` is `loader`. */
const route = (loader: string) =>
  `${prelude}craftRoutes([{ path: 'billing', loadChildren: ${loader} }]);`;

const valid = [
  route(`async () => { void router.navigateByUrl('/a'); return routes; }`),
  route(`async () => { router.navigateByUrl('/a'); return routes; }`),
  route(`() => { router.navigate({ to: 'a' }); return routes; }`),
  route(
    `function* () { yield* CraftRouter.navigate({ to: 'a' }); return routes; }`,
  ),
  route(
    `async () => { router.navigateByUrl('/a').catch(report); return routes; }`,
  ),
  route(
    `async () => { const p = router.navigateByUrl('/a'); p.catch(report); return routes; }`,
  ),
  // Outside a loadChildren
  `${prelude}async function leave() { await router.navigateByUrl('/a'); }`,
  `${prelude}craftRoutes([{ path: 'a', loadComponent: async () => { await router.navigateByUrl('/a'); } }]);`,
  // Not the router
  route(`async () => { await wizard.navigate('next'); return routes; }`),
  route(`async () => { await navigate('next'); return routes; }`),
  route(
    `async () => { await window.navigation.navigate('/a'); return routes; }`,
  ),
  route(
    `async () => { const router = { navigate: async () => 1 }; await router.navigate(); return routes; }`,
  ),
  // A listener that nothing awaits
  route(
    `() => { bus.on('go', async () => { await router.navigateByUrl('/a'); }); return routes; }`,
  ),
  route(
    `() => { bus.on('go', () => router.navigateByUrl('/a')); return routes; }`,
  ),
  route(
    `() => { const go = async () => { await router.navigateByUrl('/a'); }; button.onclick = go; return routes; }`,
  ),
  route(
    `() => { const go = () => router.navigateByUrl('/a'); void go(); return routes; }`,
  ),
  route(
    `() => { void (async () => { await router.navigateByUrl('/a'); })(); return routes; }`,
  ),
  route(
    `({ withRetry }) => withRetry(import('./billing.routes')).then((m) => m.routes)`,
  ),
  route(
    `function* () { function* go() { void router.navigateByUrl('/a'); } yield* go(); return routes; }`,
  ),
  route(
    `() => { const go = () => router.navigateByUrl('/a'); bus.on('go', go); return routes; }`,
  ),
  // A promise chain that the navigation does not end
  route(
    `async () => { await load().then(() => { void router.navigateByUrl('/a'); }); }`,
  ),
];

const invalid = [
  route(
    `function* () { function* go() { yield* craftAwait(router.navigateByUrl('/a')); } yield* go(); return routes; }`,
  ),
  route(
    `() => { const go = () => router.navigateByUrl('/a'); return load().then(go); }`,
  ),
  route(
    `function* () { async function go() { await router.navigateByUrl('/a'); } yield* craftAwait(go); }`,
  ),
  route(`async () => { await router.navigateByUrl('/a'); return routes; }`),
  route(`async () => { await router.navigate({ to: 'a' }); return routes; }`),
  route(`async function () { await router.navigateByUrl('/a'); }`),
  `${prelude}craftRoutes([{ path: 'a', async loadChildren() { await router.navigateByUrl('/a'); } }]);`,
  route(`async () => { await this.appRouter.navigateByUrl('/a'); }`),
  // Generators and craftAwait
  route(
    `function* () { const router = yield* CraftRouter(); yield* craftAwait(router.navigateByUrl('/a')); return routes; }`,
  ),
  route(
    `function* () { const r = yield* CraftRouter(); yield* craftAwait(() => r.navigateByUrl('/a')); return routes; }`,
  ),
  route(
    `function* () { const p = yield* CraftRouter.navigate({ to: 'a' }); yield* craftAwait(p); return routes; }`,
  ),
  route(
    `async function* () { await (yield* CraftRouter.navigateByUrl({ to: 'a' })); }`,
  ),
  route(
    `function* () { const { navigateByUrl } = yield* CraftRouter(); yield* craftAwait(navigateByUrl('/a')); }`,
  ),
  route(`function* () { return yield* CraftRouter.navigate({ to: 'a' }); }`),
  // Returned
  route(`() => router.navigateByUrl('/a')`),
  route(`() => { return router.navigateByUrl('/a'); }`),
  route(`() => router.navigateByUrl('/a').then(() => routes)`),
  route(
    `async () => { await router.navigateByUrl('/a').catch(report); return routes; }`,
  ),
  route(
    `async () => { await Promise.all([router.navigateByUrl('/a'), load()]); }`,
  ),
  // Held in a variable
  route(
    `async () => { const p = router.navigateByUrl('/a'); await load(); await p; return routes; }`,
  ),
  route(
    `() => { const p = router.navigateByUrl('/a'); return p.then(() => routes); }`,
  ),
  route(`async () => { let p; p = router.navigateByUrl('/a'); await p; }`),
  // Wrapped
  route(
    `({ withRetry }) => withRetry(import('./a')).then(async (m) => { await router.navigateByUrl('/a'); return m.routes; })`,
  ),
  route(`({ withRetry }) => withRetry(router.navigateByUrl('/a'))`),
  route(`withRetry(async () => { await router.navigateByUrl('/a'); })`),
  route(
    `craftGen(function* () { yield* craftAwait(router.navigateByUrl('/a')); })`,
  ),
  // Functions of the loader that it waits for
  route(
    `async () => { const go = async () => { await router.navigateByUrl('/a'); }; await go(); }`,
  ),
  route(
    `async () => { await (async () => { await router.navigateByUrl('/a'); })(); }`,
  ),
  // A loader declared apart
  `${prelude}const load = async () => { await router.navigateByUrl('/a'); }; craftRoutes([{ path: 'a', loadChildren: load }]);`,
  `${prelude}async function loadChildren() { await router.navigateByUrl('/a'); } craftRoutes([{ path: 'a', loadChildren }]);`,
];

describe('no-awaited-navigation-in-load-children', () => {
  it('stays quiet when the loader does not wait for the navigation', async () => {
    expect(
      (await lint(valid)).filter(({ messages }) => messages.length > 0),
    ).toEqual([]);
  });

  it('reports once a navigation that the loader waits for', async () => {
    const results = await lint(invalid);
    expect(results.filter(({ messages }) => messages.length !== 1)).toEqual([]);
    expect(results[0]?.messages[0]).toMatch(/outlet stays empty.*void router/s);
  });
});

describe('no-awaited-navigation-in-load-children preset', () => {
  it('is part of recommended and plainFrontend, as an error', () => {
    for (const preset of ['recommended', 'plainFrontend']) {
      expect(plugin.configs[preset].rules).toHaveProperty(
        'craft-ts/no-awaited-navigation-in-load-children',
        'error',
      );
    }
  });
});
