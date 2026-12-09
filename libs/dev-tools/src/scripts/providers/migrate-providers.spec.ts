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
      name: 'a namespace import is followed',
      source: `import * as craft from '@craft-ts/core';
        export const a = craft.query('q', { providers: [p()], params: () => 1, loader: async () => 1 });`,
      contains: ['.pipe(withProviders(() => [p()]))'],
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
      name: 'a withProviders from another module is reported, not shadowed',
      source: `import { withProviders } from './mine';
        ${CORE}
        export const a = query('q', { providers: [p()], params: () => 1, loader: async () => 1 });`,
      contains: ['providers: [p()]'],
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
