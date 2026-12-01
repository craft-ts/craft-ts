import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./require-primitive-derived-property.cjs');
const tempDirectories: string[] = [];

describe('require-primitive-derived-property', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('reports methods that depend on one locally declared primitive', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { craftService, craftMethod as method, state } from '@craft-ts/core';
        const { Counter } = craftService({ name: 'counter' }, function* () {
          const count = yield* state('count', 0, function* ({ update }) {
            yield* method('addOne', () => update(value => value + 1));
            yield* method('subtractOne', () => update(value => value - 1));
          });
          yield* method('addOne', function* () { yield* count.addOne(); });
          yield* method('subtractOne', function* () { yield* count.subtractOne(); });
        });
      `,
    });
    expect(messages).toEqual([
      "'addOne' only depends on the 'count' primitive in the same Craft entity. Define the method in that primitive's insertion instead of a separate craftMethod.",
      "'subtractOne' only depends on the 'count' primitive in the same Craft entity. Define the method in that primitive's insertion instead of a separate craftMethod.",
    ]);
  });

  it('leaves methods with multiple primitives or sources and unrelated methods alone', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { craftService, craftMethod, source$, state } from '@craft-ts/core';
        const outside = state('outside', 0);
        const { Counter } = craftService({ name: 'counter' }, function* () {
          const count = yield* state('count', 0);
          const other = yield* state('other', 0);
          const changed$ = yield* source$('changed$');
          yield* craftMethod('both', function* () { yield* count.set(1); yield* other.set(2); });
          yield* craftMethod('eventAndState', function* () { changed$.emit(); yield* count.set(1); });
          yield* craftMethod('event', function* () { changed$.emit(); });
          yield* craftMethod('external', function* () { yield* outside.set(1); });
        });
      `,
    });
    expect(messages).toEqual([]);
  });

  it('leaves methods that also act outside their primitive alone', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { craftService, craftMethod, state } from '@craft-ts/core';
        import { Activity } from './activity';
        import { storeChoice } from './storage';
        const { Picker } = craftService({ name: 'picker' }, function* () {
          const choice = yield* state('choice', '', function* ({ set }) {
            yield* craftMethod('choose', (value: string) => set(value));
          });
          const helper = function* (value: string) { yield* choice.choose(value); };
          yield* craftMethod('withService', function* (value: string) {
            yield* choice.choose(value);
            yield* Activity.changed();
          });
          yield* craftMethod('withStorage', function* (value: string) {
            yield* choice.choose(value);
            storeChoice(value);
          });
          yield* craftMethod('withHelper', function* (value: string) {
            yield* choice.choose(value);
            yield* helper(value);
          });
          yield* craftMethod('withLocal', function* (value: string) {
            const next = value.trim();
            if (!next) return;
            yield* choice.choose(next);
          });
        });
      `,
    });
    expect(messages).toEqual([
      "'withLocal' only depends on the 'choice' primitive in the same Craft entity. Define the method in that primitive's insertion instead of a separate craftMethod.",
    ]);
  });

  it('reports a computed that only depends on a query in the same component', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { computed } from '@angular/core';
        import { craftComponent, query } from '@craft-ts/core';

        const Demo = craftComponent('Demo', {}, function* () {
          const userQuery = yield* query('userQuery', {});
          const total = computed(() => userQuery.value()?.length ?? 0);
          return null;
        });
      `,
    });

    expect(messages).toEqual([
      "'total' only depends on the 'userQuery' primitive in the same Craft entity. Define it in that primitive's insertion instead of creating a separate computed.",
    ]);
  });

  it('reports craftComputed as well', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { craftComponent, craftComputed, query } from '@craft-ts/core';

        const Demo = craftComponent('Demo', {}, function* () {
          const userQuery = yield* query('userQuery', {});
          const total = yield* craftComputed('total', () => userQuery.value()?.length ?? 0);
          return null;
        });
      `,
    });

    expect(messages).toHaveLength(1);
  });

  it('reports a computed that only depends on a queryEffect in the same component', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { craftComponent, craftComputed } from '@craft-ts/core';
        import { queryEffect } from '@craft-ts/effect';

        const Demo = craftComponent('Demo', {}, function* () {
          const layerScopeQuery = yield* queryEffect('layerScopeQuery', {
            params: () => 'route',
            loader: () => loadLayerScope,
          });
          const result = craftComputed('result', function* () {
            return yield* layerScopeQuery.value();
          });
          return null;
        });
      `,
    });

    expect(messages).toEqual([
      "'result' only depends on the 'layerScopeQuery' primitive in the same Craft entity. Define it in that primitive's insertion instead of creating a separate computed.",
    ]);
  });

  it('reports generator craftComputed values derived from one primitive', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { craftComponent, craftComputed, query } from '@craft-ts/core';

        const Demo = craftComponent('Demo', {}, function* () {
          const userQuery = yield* query('userQuery', {});
          const total = craftComputed('total', function* () {
            return (yield* userQuery.value())?.length ?? 0;
          });
          return null;
        });
      `,
    });

    expect(messages).toEqual([
      "'total' only depends on the 'userQuery' primitive in the same Craft entity. Define it in that primitive's insertion instead of creating a separate computed.",
    ]);
  });

  it('reports a directly yielded named craftComputed in a craftService', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { craftComputed, craftService, query } from '@craft-ts/core';

        const { Archive } = craftService({ name: 'Archive' }, function* () {
          const coverage = yield* query('coverage', {});
          yield* craftComputed('coverageLoading', function* () {
            return yield* coverage.isLoading();
          });
        });
      `,
    });

    expect(messages).toEqual([
      "'coverageLoading' only depends on the 'coverage' primitive in the same Craft entity. Define it in that primitive's insertion instead of creating a separate computed.",
    ]);
  });

  it('also reports values derived in a craft service', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { computed } from '@angular/core';
        import { craftService, query } from '@craft-ts/core';

        const { UserService } = craftService({ name: 'UserService', providedIn: 'global' }, function* () {
          const userQuery = yield* query('userQuery', {});
          const total = computed(() => userQuery.value()?.length ?? 0);
          return { userQuery, total };
        });
      `,
    });

    expect(messages).toHaveLength(1);
  });

  it('ignores computations with multiple primitive dependencies', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { computed } from '@angular/core';
        import { craftComponent, query, state } from '@craft-ts/core';

        const Demo = craftComponent('Demo', {}, function* () {
          const userQuery = yield* query('userQuery', {});
          const page = yield* state('page', 1);
          const total = computed(() => (userQuery.value()?.length ?? 0) + page());
          return null;
        });
      `,
    });

    expect(messages).toEqual([]);
  });

  it('does not report a computed outside a Craft entity or inside an insertion', async () => {
    const { messages } = await lintFixture({
      'src/app/demo.ts': `
        import { computed } from '@angular/core';
        import { craftComponent, query } from '@craft-ts/core';

        const queryOutside = query('queryOutside', {});
        const outside = computed(() => queryOutside.value());
        const Demo = craftComponent('Demo', {}, function* () {
          const userQuery = yield* query(
            'userQuery',
            {},
            function* ({ state }) {
              yield* craftExpose('total', computed(() => state()?.length ?? 0));
            },
          );
          return null;
        });
      `,
    });

    expect(messages).toEqual([]);
  });

  it('autofixes a query insertion and keeps the local property available', async () => {
    const { output, messages } = await lintFixture(
      {
        'src/app/demo.ts': `
          import { computed } from '@angular/core';
          import { craftComponent, query } from '@craft-ts/core';

          const Demo = craftComponent('Demo', {}, function* () {
            const userQuery = yield* query('userQuery', {});
            const total = computed(() => userQuery.value()?.length ?? 0);
            return null;
          });
        `,
      },
      { fix: true },
    );

    expect(messages).toEqual([]);
    expect(output).toContain(
      "const userQuery = yield* query('userQuery', {}, function* ({ state }) { yield* craftExpose('total', computed(() => state()?.length ?? 0)); });",
    );
    expect(output).toContain('const total = userQuery.total;');
    expect(output).toContain(
      "import { craftComponent, query, craftExpose } from '@craft-ts/core';",
    );
  });

  it('composes with an existing insertion and adds missing imports', async () => {
    const { output, messages } = await lintFixture(
      {
        'src/app/demo.ts': `
          import { craftComponent, craftComputed, insertStoragePersister, query } from '@craft-ts/core';

          const Demo = craftComponent('Demo', {}, function* () {
            const userQuery = yield* query('userQuery', {}, insertStoragePersister(craftUnique({
              key: 'user',
            })));
            const total = craftComputed('total', () => userQuery.value()?.length ?? 0);
            return null;
          });
        `,
      },
      { fix: true },
    );

    expect(messages).toEqual([]);
    expect(output).toContain(
      "import { craftComponent, craftComputed, insertStoragePersister, query, insertQueryPipe, craftExpose } from '@craft-ts/core';",
    );
    expect(output).toContain(
      "insertQueryPipe(insertStoragePersister(craftUnique({\n              key: 'user',\n            })), function* ({ state }) { yield* craftExpose('total', computed(() => state()?.length ?? 0)); })",
    );
    expect(output).toContain("import { computed } from '@angular/core';");
  });
});

async function lintFixture(
  files: Record<string, string>,
  options: { fix?: boolean } = {},
): Promise<{ messages: string[]; output: string }> {
  const directory = await mkdtemp(
    join(tmpdir(), 'require-primitive-derived-property-rule-'),
  );
  tempDirectories.push(directory);

  await writeFixtureFiles(directory, {
    'tsconfig.json': JSON.stringify(
      {
        compilerOptions: { module: 'preserve', strict: true, target: 'ES2022' },
      },
      null,
      2,
    ),
    ...files,
  });

  const eslint = new ESLint({
    cwd: directory,
    fix: options.fix,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        },
        plugins: { local: { rules: { rule: rule as never } } },
        rules: { 'local/rule': 'error' },
      },
    ],
  });

  const results = await eslint.lintFiles(['src/**/*.ts']);
  const result = results[0];
  return {
    messages: results.flatMap((item) =>
      item.messages.map((message) => message.message),
    ),
    output:
      result.output ??
      (await readFile(join(directory, 'src/app/demo.ts'), 'utf8')),
  };
}

async function writeFixtureFiles(
  rootDirectory: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [relativePath, source] of Object.entries(files)) {
    const filePath = join(rootDirectory, relativePath);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, source.trimStart(), 'utf8');
  }
}
