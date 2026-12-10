import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runProvidersMigration } from './migrate-providers';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const ROUTES = `import { craftRoutes, craftRoute } from '@craft-ts/core';
        import { loadCraftComponent } from '@craft-ts/component';`;
const CORE =
  "import { query, state, mutation, asyncProcess, craftMethod, craftAppConfig } from '@craft-ts/core';";

describe('providers migration', () => {
  it.each([
    {
      name: 'a query takes its providers through the pipe',
      source: `${CORE}
        export const a = query('q', { providers: [provideApi()], params: () => 1, loader: async () => 1 });`,
      contains: ['.pipe(withProviders(() => [provideApi()]))', 'withProviders'],
      excludes: ['providers: ['],
    },
    {
      name: 'a query with an insertion keeps it before the pipe',
      source: `${CORE}
        export const a = query('q', { providers: [p()], params: () => 1, loader: async () => 1 }, function* () {});`,
      contains: ['function* () {}).pipe(withProviders(() => [p()]))'],
    },
    {
      name: 'a state with $self keeps $self',
      source: `${CORE}
        export const a = state('s', { $self: 0, providers: [p()] });`,
      contains: ['{ $self: 0 }', '.pipe(withProviders(() => [p()]))'],
    },
    {
      name: 'a craftMethod object config becomes a name',
      source: `${CORE}
        export const a = craftMethod({ name: 'm', providers: [p()] }, function* () {});`,
      contains: [
        "craftMethod('m', function* () {})",
        '.pipe(withProviders(() => [p()]))',
      ],
      excludes: ['name:'],
    },
    {
      name: 'an aliased import is followed',
      source: `import { query as load } from '@craft-ts/core';
        export const a = load('q', { providers: [p()], params: () => 1, loader: async () => 1 });`,
      contains: ['.pipe(withProviders(() => [p()]))', 'withProviders'],
    },
    {
      name: 'a namespace import is followed and reused',
      source: `import * as craft from '@craft-ts/core';
        export const a = craft.query('q', { providers: [p()], params: () => 1, loader: async () => 1 });`,
      contains: ['.pipe(craft.withProviders(() => [p()]))'],
      excludes: ['import { withProviders }'],
    },
    {
      name: 'the app config keeps its registry and pipes its providers',
      source: `${CORE}
        export const app = craftAppConfig({ appStart: { Log }, providers: [a(), b()] });`,
      contains: [
        'craftAppConfig({ appStart: { Log } }).pipe(withProviders(() => [a(), b()]))',
      ],
    },
    {
      name: 'an app config with only providers loses its argument',
      source: `${CORE}
        export const app = craftAppConfig({ providers: [] });`,
      contains: ['craftAppConfig().pipe(withProviders(() => []))'],
    },
    {
      name: 'a local function with the same name is left alone',
      source: `const query = (name: string, config: { providers: unknown[] }) => config;
        export const a = query('q', { providers: [1] });`,
      contains: ['providers: [1]'],
      unchanged: true,
    },
    {
      name: 'a spread app config is reported, not patched',
      source: `${CORE}
        const common = { providers: [] };
        export const app = craftAppConfig({ ...common, providers: [p()] });`,
      contains: ['...common'],
      manual: true,
    },
    {
      name: 'the withProviders of the component package is reused',
      source: `import { withProviders } from '@craft-ts/component';
        ${CORE}
        export const a = query('q', { providers: [p()], params: () => 1, loader: async () => 1 });`,
      contains: ['.pipe(withProviders(() => [p()]))'],
      excludes: ['craftAppConfig, withProviders'],
    },
    {
      name: 'the canonical alias is preferred over an existing compatibility alias',
      source: `import { query, withProviders as scope } from '@craft-ts/core';
        import { withProviders as compatibleScope } from '@craft-ts/component';
        export const a = query('q', { providers: [p()], params: () => 1, loader: async () => 1 });
        export const already = compatibleScope(() => [p()]);`,
      contains: [
        '.pipe(scope(() => [p()]))',
        'already = compatibleScope(() => [p()])',
      ],
      excludes: ['.pipe(compatibleScope', 'import { withProviders }'],
    },
    {
      name: 'an available compatibility alias is used when the core alias is shadowed',
      source: `import { query, withProviders as scope } from '@craft-ts/core';
        import { withProviders as compatibleScope } from '@craft-ts/component';
        export function make(scope: number) {
          return query('q', { providers: [p(scope)], params: () => 1, loader: async () => 1 });
        }`,
      contains: ['.pipe(compatibleScope(() => [p(scope)]))'],
      excludes: ['.pipe(scope', 'import { withProviders }'],
    },
    {
      name: 'a type-only alias is not used as a value',
      source: `import { craftAppConfig, type withProviders as scope } from '@craft-ts/core';
        export const app = craftAppConfig({ providers: [] });`,
      contains: [
        '.pipe(withProviders(() => []))',
        'type withProviders as scope, withProviders',
      ],
      excludes: ['.pipe(scope'],
    },
    {
      name: 'a name-only craftMethod config does not add a provider import',
      source: `import { craftMethod } from '@craft-ts/core';
        export const method = craftMethod({ name: 'm' }, function* () {});`,
      contains: ["craftMethod('m', function* () {})"],
      excludes: ['withProviders'],
    },
    {
      name: 'a withProviders from another module is reported, not shadowed',
      source: `import { withProviders } from './mine';
        ${CORE}
        export const a = query('q', { providers: [p()], params: () => 1, loader: async () => 1 });`,
      contains: ['providers: [p()]'],
      manual: true,
    },
    {
      name: 'a route object with providers becomes a craftRoute builder',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [{ path: 'a', providers: [p()], loadComponent: load }]);`,
      contains: [
        "craftRoute('a', { loadComponent: load }).withProviders(() => [p()])",
        'craftRoutes, craftRoute',
      ],
      excludes: ['providers: ['],
    },
    {
      name: 'a raw providersFn becomes the callback of withProviders',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [{ path: 'a', providersFn: ({ Data }) => [p(Data)], loadComponent: load }]);`,
      contains: [
        "craftRoute('a', { loadComponent: load }).withProviders(({ Data }) => [p(Data)])",
      ],
      excludes: ['providersFn'],
    },
    {
      name: 'handleExceptions becomes the third argument of craftRoute',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [{ path: 'a', providers: [p()], handleExceptions: { E: h }, loadComponent: load }]);`,
      contains: [
        "craftRoute('a', { loadComponent: load }, { E: h }).withProviders(() => [p()])",
      ],
      excludes: ['handleExceptions'],
    },
    {
      name: 'a shorthand path property is read, not lost',
      source: `${ROUTES}
        const path = 'a';
        export const { r } = craftRoutes('r', [{ path, ...loadCraftComponent(loader, [p()]) }]);`,
      contains: [
        'craftRoute(path, { ...loadCraftComponent(loader) }).withProviders(() => [p()])',
      ],
    },
    {
      name: 'a route without a readable path is reported and left untouched',
      source: `${ROUTES}
        const base = { path: 'a' };
        export const { r } = craftRoutes('r', [{ ...base, ...loadCraftComponent(loader, [p()]) }]);`,
      contains: ['loadCraftComponent(loader, [p()])'],
      excludes: ['.withProviders'],
      manual: true,
    },
    {
      name: 'a withProviders parameter in scope is reported, not captured',
      source: `${CORE}
        export function f(withProviders: unknown) {
          return query('q', { providers: [p()], params: () => 1, loader: async () => 1 });
        }`,
      contains: ['providers: [p()]'],
      excludes: ['.pipe('],
      manual: true,
    },
    {
      name: 'a craftRoute from another module is reported, not reused',
      source: `import { craftRoutes } from '@craft-ts/core';
        import { craftRoute } from './mine';
        export const { r } = craftRoutes('r', [{ path: 'a', providers: [p()], loadComponent: load }]);`,
      contains: ['providers: [p()]'],
      manual: true,
    },
    {
      name: 'a routes array written in the same file is migrated',
      source: `${ROUTES}
        const routes = [{ path: 'a', providers: [p()], loadComponent: load }] as const;
        export const { r } = craftRoutes('r', routes);`,
      contains: [
        "craftRoute('a', { loadComponent: load }).withProviders(() => [p()])",
      ],
    },
    {
      name: 'a routes array from another file is reported',
      source: `${ROUTES}
        import { routes } from './routes';
        export const { r } = craftRoutes('r', routes);`,
      contains: ["craftRoutes('r', routes)"],
      manual: true,
    },
    {
      name: 'a shorthand providers property is migrated',
      source: `${ROUTES}
        const providers = [p()];
        export const { r } = craftRoutes('r', [{ path: 'a', providers, loadComponent: load }]);`,
      contains: [
        "craftRoute('a', { loadComponent: load }).withProviders(() => providers)",
      ],
    },
    {
      name: 'the second argument of loadCraftComponent moves to withProviders',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [{ path: 'a', ...loadCraftComponent(loader, [p()]) }]);`,
      contains: [
        "craftRoute('a', { ...loadCraftComponent(loader) }).withProviders(() => [p()])",
      ],
    },
    {
      name: 'a craftRoute builder gets withProviders after its call',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [craftRoute('a', { ...loadCraftComponent(loader, [p()]) })]);`,
      contains: [
        "craftRoute('a', { ...loadCraftComponent(loader) }).withProviders(() => [p()])",
      ],
    },
    {
      name: 'children are migrated too',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [{ path: 'a', children: [{ path: 'b', providers: [p()] }] }]);`,
      contains: ["craftRoute('b', {}).withProviders(() => [p()])"],
    },
    {
      name: 'a route with providers in two places is reported',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [{ path: 'a', providers: [q()], ...loadCraftComponent(loader, [p()]) }]);`,
      contains: ['providers: [q()]', 'loadCraftComponent(loader, [p()])'],
      manual: true,
    },
    {
      name: 'a route that already calls withProviders is reported',
      source: `${ROUTES}
        export const { r } = craftRoutes('r', [craftRoute('a', { providers: [q()] }).withProviders(() => [p()])]);`,
      contains: ['providers: [q()]'],
      manual: true,
    },
    {
      name: 'providers given to loadCraftComponent outside a route list are reported',
      source: `${ROUTES}
        export const fragment = loadCraftComponent(loader, [p()]);`,
      contains: ['loadCraftComponent(loader, [p()])'],
      manual: true,
    },
  ])('$name', async (scenario) => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'subject.ts': scenario.source,
    });
    const run = (check = false) =>
      runProvidersMigration({
        rootDir: root,
        write: true,
        check,
        failOnManual: true,
        log: () => undefined,
      });
    const first = await run();
    const output = await readFile(join(root, 'subject.ts'), 'utf8');
    for (const text of scenario.contains) expect(output).toContain(text);
    for (const text of scenario.excludes ?? [])
      expect(output).not.toContain(text);
    expect(first.diagnostics.length > 0).toBe(scenario.manual === true);
    expect(first.exitCode).toBe(scenario.manual ? 1 : 0);
    if (scenario.unchanged) expect(first.changedFiles).toEqual([]);
    if (!scenario.manual) {
      const second = await run(true);
      expect(second.changedFiles).toEqual([]);
      expect(second.exitCode).toBe(0);
    }
  });

  it('adds the import to an existing @craft-ts/core import and fails check before writing', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'subject.ts': `import { query } from '@craft-ts/core';
        export const a = query('q', { providers: [p()], params: () => 1, loader: async () => 1 });`,
    });
    const dry = await runProvidersMigration({
      rootDir: root,
      check: true,
      write: false,
      log: () => undefined,
    });
    expect(dry.exitCode).toBe(1);
    await runProvidersMigration({
      rootDir: root,
      write: true,
      log: () => undefined,
    });
    const output = await readFile(join(root, 'subject.ts'), 'utf8');
    expect(output).toContain(
      "import { query, withProviders } from '@craft-ts/core'",
    );
  });
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-providers-'));
  directories.push(root);
  await Promise.all(
    Object.entries(files).map(async ([path, contents]) => {
      const full = join(root, path);
      await mkdir(join(full, '..'), { recursive: true });
      await writeFile(full, contents, 'utf8');
    }),
  );
  return root;
}
