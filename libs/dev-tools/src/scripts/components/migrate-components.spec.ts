import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runComponentsMigration } from './migrate-components';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('components migration', () => {
  it('reports each Angular decorator it cannot convert, with file and line', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'card.ts': `import { Component, Directive as Dir, Pipe } from '@angular/core';

@Component({ template: '' })
export class Card {}

@Dir({ selector: '[hl]' })
export class Highlight {}

@Pipe({ name: 'money' })
export class Money {}
`,
      'namespace.ts': `import * as ng from '@angular/core';

@ng.Component({ template: '' })
export class Panel {}
`,
      'other.ts': `import { Component } from './other-framework';
import { Injectable } from '@angular/core';

@Component()
export class NotAngular {}

@Injectable()
export class Store {}
`,
    });
    const logs: string[] = [];

    const result = await runComponentsMigration({
      rootDir: root,
      write: true,
      failOnManual: true,
      log: (message) => logs.push(message),
    });

    expect(
      result.diagnostics
        .map(
          (diagnostic) =>
            `${diagnostic.code} ${diagnostic.filePath.slice(root.length + 1)}:${diagnostic.line}`,
        )
        .sort(),
    ).toEqual([
      'ANGULAR_DECORATOR_MANUAL card.ts:3',
      'ANGULAR_DECORATOR_MANUAL card.ts:6',
      'ANGULAR_DECORATOR_MANUAL card.ts:9',
      'ANGULAR_DECORATOR_MANUAL namespace.ts:3',
    ]);
    expect(logs).toContain(
      `${join(root, 'card.ts')}:3 Angular @Component on 'Card' is not converted by craft-migrate: rewrite it with craftComponent(...).`,
    );
    expect(result.changedFiles).toEqual([]);
    expect(result.exitCode).toBe(1);
  });

  it('migrates the legacy component factory, adds its name, and is idempotent', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'card.ts': `
        import { component } from '@craft-ts/component';
        export const Card = component({}, () => ({}), () => []);
      `,
    });

    const first = await runComponentsMigration({
      rootDir: root,
      write: true,
      log: () => undefined,
    });
    const output = await readFile(join(root, 'card.ts'), 'utf8');

    expect(first.diagnostics).toEqual([]);
    expect(first.changedFiles).toContain(join(root, 'card.ts'));
    expect(output).toContain(
      "import { craftComponent } from '@craft-ts/component'",
    );
    expect(output).toContain("craftComponent('Card', () => [])");

    const second = await runComponentsMigration({
      rootDir: root,
      write: true,
      log: () => undefined,
    });
    expect(second.changedFiles).toEqual([]);
    expect(second.diagnostics).toEqual([]);
  });

  it('turns provider lists into callbacks and withComponentProviders into withProviders', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'card.ts': `
        import {
          craftComponent,
          withComponentProviders,
          withProviders,
        } from '@craft-ts/component';
        export const Card = craftComponent('Card', () => [])
          .pipe(withProviders([provideStore()]))
          .pipe(withComponentProviders(({ id }) => [provideCard({ id })]));
      `,
      'badge.ts': `
        import { craftComponent, withComponentProviders } from '@craft-ts/component';
        export const Badge = craftComponent('Badge', () => []).pipe(
          withComponentProviders(() => [provideBadge()]),
        );
      `,
    });

    const run = () =>
      runComponentsMigration({
        rootDir: root,
        write: true,
        log: () => undefined,
      });
    const first = await run();
    const card = await readFile(join(root, 'card.ts'), 'utf8');
    const badge = await readFile(join(root, 'badge.ts'), 'utf8');

    expect(first.diagnostics).toEqual([]);
    expect(card).toContain('withProviders(() => [provideStore()])');
    expect(card).toContain('withProviders(({ id }) => [provideCard({ id })])');
    expect(card).not.toContain('withComponentProviders');
    expect(badge).toContain(
      "import { craftComponent } from '@craft-ts/component'",
    );
    expect(badge).toContain("import { withProviders } from '@craft-ts/core'");
    expect(badge).toContain('withProviders(() => [provideBadge()])');
    expect((await run()).changedFiles).toEqual([]);
  });

  const IMPORT =
    "import { craftComponent, withProviders, withComponentProviders } from '@craft-ts/component';";
  it.each([
    {
      name: 'a named callback keeps its call',
      source: `${IMPORT}
        const buildProviders = () => [provideA()];
        export const A = craftComponent('A', () => []).pipe(withComponentProviders(buildProviders));`,
      contains: ['withProviders(buildProviders)'],
      excludes: ['() => buildProviders'],
    },
    {
      name: 'a parenthesized callback keeps its call',
      source: `${IMPORT}
        export const A = craftComponent('A', () => []).pipe(withComponentProviders((() => [provideA()])));`,
      contains: ['withProviders((() => [provideA()]))'],
      excludes: ['() => (()'],
    },
    {
      name: 'an already migrated named callback is untouched',
      source: `import { craftComponent, withProviders } from '@craft-ts/component';
        const buildProviders = () => [provideA()];
        export const A = craftComponent('A', () => []).pipe(withProviders(buildProviders));`,
      contains: ['withProviders(buildProviders)'],
      excludes: ['() => buildProviders'],
      unchanged: true,
    },
    {
      name: 'a named list is wrapped',
      source: `${IMPORT}
        const list = [provideA()];
        export const A = craftComponent('A', () => []).pipe(withProviders(list));`,
      contains: ['withProviders(() => list)'],
    },
    {
      name: 'an alias keeps naming the operator',
      source: `import { craftComponent, withComponentProviders as scope } from '@craft-ts/component';
        export const A = craftComponent('A', () => []).pipe(scope(() => [provideA()]));`,
      contains: [
        "import { withProviders as scope } from '@craft-ts/core'",
        'scope(() => [provideA()])',
      ],
      excludes: ['withComponentProviders'],
    },
    {
      name: 'a reference that is not a call keeps its local name',
      source: `import { craftComponent, withComponentProviders } from '@craft-ts/component';
        export const operator = withComponentProviders;`,
      contains: [
        'withProviders as withComponentProviders',
        'operator = withComponentProviders',
      ],
    },
    {
      name: 'a non-call reference next to a modern import keeps the local name',
      source: `${IMPORT}
        export const operator = withComponentProviders;
        export const A = craftComponent('A', () => []).pipe(withProviders([provideA()]));`,
      contains: [
        'operator = withComponentProviders',
        'withProviders(() => [provideA()])',
      ],
    },
    {
      name: 'a namespace member follows the rename',
      source: `import * as C from '@craft-ts/component';
        export const A = C.craftComponent('A', () => []).pipe(C.withComponentProviders(() => [provideA()]));`,
      contains: ['C.withProviders(() => [provideA()])'],
      excludes: ['withComponentProviders'],
    },
    {
      name: 'the canonical binding wins when both compatible entrypoints exist',
      source: `import { withProviders as scope } from '@craft-ts/core';
        import { withComponentProviders, withProviders as compat } from '@craft-ts/component';
        export const migrated = withComponentProviders(() => []);
        export const untouched = compat(() => []);`,
      contains: [
        'migrated = scope(() => [])',
        'untouched = compat(() => [])',
        "import { withProviders as scope } from '@craft-ts/core'",
      ],
      excludes: ['withComponentProviders', 'scope, withProviders'],
    },
    {
      name: 'a shadowed canonical alias is not captured',
      source: `import { withProviders as scope } from '@craft-ts/core';
        import { withComponentProviders } from '@craft-ts/component';
        export function wrap(scope: () => void) {
          scope();
           return withComponentProviders(() => []);
        }`,
      contains: ['return withProviders(() => [])', 'scope();'],
      excludes: ['return scope(() => [])', 'withComponentProviders'],
    },
    {
      name: 'the import declaration goes away with its last specifier',
      source: `import { withComponentProviders } from '@craft-ts/component';
        export const migrated = withComponentProviders(() => []);`,
      contains: [
        "import { withProviders } from '@craft-ts/core'",
        'migrated = withProviders(() => [])',
      ],
      excludes: ["'@craft-ts/component'", 'import {  }', 'import { }'],
    },
    {
      name: 'an import keeping a default or namespace binding stays',
      source: `import Legacy, { withComponentProviders } from '@craft-ts/component';
        export const migrated = withComponentProviders(() => []);
        export const other = Legacy;`,
      contains: [
        "import Legacy from '@craft-ts/component'",
        'migrated = withProviders(() => [])',
      ],
      excludes: ['withComponentProviders'],
    },
    {
      name: 'legacy calls can reuse a canonical namespace without a new import',
      source: `import * as core from '@craft-ts/core';
        import { withComponentProviders } from '@craft-ts/component';
        export const migrated = withComponentProviders(() => []);`,
      contains: ['migrated = core.withProviders(() => [])'],
      excludes: ['withComponentProviders', 'import { withProviders }'],
    },
    {
      name: 'a canonical imported callback with unresolved type is left alone',
      source: `import { withProviders } from '@craft-ts/core';
        import { factory } from './somewhere';
        export const op = withProviders(factory);`,
      contains: ['withProviders(factory)'],
      unchanged: true,
    },
    {
      name: 'new component provider options import the canonical operator',
      source: `import { craftComponent } from '@craft-ts/component';
        export const A = craftComponent('A', { providers: [] }, () => []);`,
      contains: [
        "import { withProviders } from '@craft-ts/core'",
        '.pipe(withProviders(() => []))',
      ],
      excludes: ['providers:'],
    },
    {
      name: 'new component provider options can reuse a compatibility alias',
      source: `import { craftComponent, withProviders as scope } from '@craft-ts/component';
        export const A = craftComponent('A', { providers: [] }, () => []);`,
      contains: ['.pipe(scope(() => []))'],
      excludes: ['providers:', '@craft-ts/core'],
    },
    {
      name: 'a homonym that is not the operator is left alone',
      source: `const withComponentProviders = (list: unknown[]) => list;
        export const value = withComponentProviders([1]);`,
      contains: ['withComponentProviders([1])'],
      unchanged: true,
    },
    {
      name: 'a spread is reported, not patched',
      source: `${IMPORT}
        export const make = (...args: unknown[]) => craftComponent('A', () => []).pipe(withProviders(...args));`,
      contains: ['withProviders(...args)'],
      excludes: ['() => ...args'],
      manual: true,
    },
    {
      name: 'an awaited list is reported, not patched',
      source: `${IMPORT}
        export const make = async (list: Promise<unknown[]>) => craftComponent('A', () => []).pipe(withProviders(await list));`,
      contains: ['withProviders(await list)'],
      excludes: ['() => await'],
      manual: true,
    },
    {
      name: 'a re-exported operator is reported, not patched',
      source: `import { withComponentProviders } from '@craft-ts/component';
        export { withComponentProviders };`,
      contains: ['withComponentProviders'],
      manual: true,
    },
    {
      name: 'a parameter named withProviders keeps its own binding',
      source: `import { withComponentProviders } from '@craft-ts/component';
        export function wrap(withProviders: (value: number) => void) {
          withProviders(1);
          return withComponentProviders(() => []);
        }`,
      contains: [
        'withProviders as withComponentProviders',
        'withProviders(1)',
        'withComponentProviders(() => [])',
      ],
    },
    {
      name: 'a default import named withProviders keeps its own binding',
      source: `import withProviders from './other';
        import { withComponentProviders } from '@craft-ts/component';
        export const op = withComponentProviders(() => []);
        export const keep = withProviders;`,
      contains: [
        'withProviders as withComponentProviders',
        'keep = withProviders',
        'op = withComponentProviders(() => [])',
      ],
    },
    {
      name: 'a shorthand property keeps its public key',
      source: `import { withComponentProviders } from '@craft-ts/component';
        export const api = { withComponentProviders };`,
      contains: [
        'withProviders as withComponentProviders',
        'api = { withComponentProviders }',
      ],
    },
    {
      name: 'a direct re-export is reported, not patched',
      source: `export { withComponentProviders } from '@craft-ts/component';`,
      contains: [
        "export { withComponentProviders } from '@craft-ts/component'",
      ],
      manual: true,
    },
  ])('provider operators: $name', async (scenario) => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'subject.ts': scenario.source,
    });
    const run = (check = false) =>
      runComponentsMigration({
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

  it('fails check mode while a legacy provider operator is still present', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'subject.ts': `${IMPORT}
        export const A = craftComponent('A', () => []).pipe(withComponentProviders(() => []));`,
    });
    const result = await runComponentsMigration({
      rootDir: root,
      check: true,
      write: false,
      log: () => undefined,
    });
    expect(result.exitCode).toBe(1);
    expect(result.remainingLegacyProviders).toBe(1);
  });

  it('folds the logic factory into the template generator', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'counter.ts': `
        import { craftComponent } from '@craft-ts/component';
        export const Counter = craftComponent(
          'Counter',
          (props: { start: number }) => {
            const count = state('count', props.start);
            return { count };
          },
          ({ count }) => div([count]),
        );
      `,
    });

    const result = await runComponentsMigration({
      rootDir: root,
      write: true,
      log: () => undefined,
    });
    const output = await readFile(join(root, 'counter.ts'), 'utf8');

    expect(result.diagnostics).toEqual([]);
    expect(output).toContain('function* (props: { start: number })');
    expect(output).toContain("const count = state('count', props.start);");
    expect(output).toContain('return div([count]);');
    expect(output).not.toContain('return { count };');
  });

  it('reports a logic factory whose members the template renames', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'counter.ts': `
        import { craftComponent } from '@craft-ts/component';
        export const Counter = craftComponent(
          'Counter',
          () => {
            const count = state('count', 0);
            return { count };
          },
          ({ count: value }) => div([value]),
        );
      `,
    });

    const result = await runComponentsMigration({
      rootDir: root,
      write: true,
      failOnManual: true,
      log: () => undefined,
    });

    expect(result.exitCode).toBe(1);
    expect(result.diagnostics[0]?.code).toBe('TEMPLATE_MERGE_MANUAL');
  });

  it('reports when a component name cannot be inferred', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'inline.ts': `
        import { component } from '@craft-ts/component';
        export function createValue() {
          return component({}, () => ({}), () => []);
        }
      `,
    });

    const result = await runComponentsMigration({
      rootDir: root,
      write: true,
      failOnManual: true,
      log: () => undefined,
    });
    expect(result.exitCode).toBe(1);
    expect(result.diagnostics[0]?.code).toBe('NAME_NOT_DEDUCIBLE');
  });

  it('fails check mode when legacy code is present and the migration is not written', async () => {
    const root = await fixture({
      'tsconfig.json': '{}',
      'legacy.ts': `
        import { component } from '@craft-ts/component';
        export const Legacy = component({}, () => ({}), () => []);
      `,
    });

    const result = await runComponentsMigration({
      rootDir: root,
      check: true,
      write: false,
      log: () => undefined,
    });
    expect(result.exitCode).toBe(1);
    expect(result.remainingLegacyComponents).toBe(1);
  });
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-components-'));
  temporaryDirectories.push(root);
  await Promise.all(
    Object.entries(files).map(async ([path, contents]) => {
      const fullPath = join(root, path);
      const { mkdir } = await import('node:fs/promises');
      await mkdir(join(fullPath, '..'), { recursive: true });
      await writeFile(fullPath, contents, 'utf8');
    }),
  );
  return root;
}
