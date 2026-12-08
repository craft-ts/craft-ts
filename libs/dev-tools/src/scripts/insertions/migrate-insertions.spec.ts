import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ts as morphTs } from 'ts-morph';
import { afterEach, describe, expect, it } from 'vitest';
import {
  migrateInsertionsInMarkdown,
  migrateInsertionsInText,
  runInsertionsMigration,
} from './migrate-insertions';

/** Strips the leading newline and the common indentation of a fixture. */
function ts(strings: TemplateStringsArray, ...values: unknown[]): string {
  const raw = String.raw({ raw: strings }, ...values).replace(/^\n/, '');
  const lines = raw.split('\n');
  const indent = Math.min(
    ...lines
      .filter((line) => line.trim() !== '')
      .map((line) => /^ */.exec(line)![0].length),
  );
  return lines
    .map((line) => line.slice(indent))
    .join('\n')
    .replace(/[ ]+$/, '');
}

function migrate(input: string, fileName = '/app/src/counter.ts') {
  return migrateInsertionsInText(input, { fileName });
}

function expectMigration(input: string, output: string) {
  const result = migrate(input);
  expect(result.text).toBe(output);
  expect(result.diagnostics.filter((item) => item.manual)).toEqual([]);
  // Idempotent: the output has nothing left to migrate.
  const again = migrate(result.text);
  expect(again.changed).toBe(false);
  expect(again.legacyBefore).toBe(0);
  return result;
}

describe('insertions migration — rewrite rules', () => {
  it('turns an object-returning arrow into a generator, one yield per property', () => {
    const result = expectMigration(
      ts`
        import { craftComputed, craftUse, on$, source$, state } from '@craft-ts/core';

        export const counter = state('counter', 0, ({ update, set, state }) => ({
          increment: () => update((c) => c + 1),
          reset: on$(reset$, () => set(0)), // listener: not exposed
          isOdd: craftUse(craftComputed('odd', function* () {
            return (yield* state()) % 2 === 1;
          })),
          bump$: source$<number>('bump'),
          label: 'counter',
        }));
      `,
      ts`
        import { craftComputed, on$, source$, state, craftExpose, craftMethod } from '@craft-ts/core';

        export const counter = state('counter', 0, function* ({ update, set, state }) {
          yield* craftMethod('increment', () => update((c) => c + 1));
          yield* on$(reset$, () => set(0)); // listener: not exposed
          yield* craftComputed('isOdd', function* () {
            return (yield* state()) % 2 === 1;
          });
          yield* source$<number, 'bump$'>('bump$');
          yield* craftExpose('label', 'counter');
        });
      `,
    );
    expect(result.legacyBefore).toBe(1);
    expect(result.legacyAfter).toBe(0);
  });

  it('turns function expressions, generators and method shorthands into craftMethod', () => {
    expectMigration(
      ts`
        import { state } from '@craft-ts/core';

        state('counter', 0, ({ set, state }) => ({
          reset: function () {
            set(0);
          },
          load: function* (id: string) {
            const value = yield* fetchValue(id);
            set(value);
          },
          double() {
            return state() * 2;
          },
          *twice(): Generator<unknown, void> {
            yield* twiceGen();
          },
          async save() {
            await persist(state());
          },
        }));
      `,
      ts`
        import { state, craftMethod } from '@craft-ts/core';

        state('counter', 0, function* ({ set, state }) {
          yield* craftMethod('reset', function () {
            set(0);
          });
          yield* craftMethod('load', function* (id: string) {
            const value = yield* fetchValue(id);
            set(value);
          });
          yield* craftMethod('double', function () {
            return state() * 2;
          });
          yield* craftMethod('twice', function* (): Generator<unknown, void> {
            yield* twiceGen();
          });
          yield* craftMethod('save', async function () {
            await persist(state());
          });
        });
      `,
    );
  });

  it('names computeds after their key and converts Angular computed()', () => {
    expectMigration(
      ts`
        import { computed } from '@angular/core';
        import { craftComputed, state } from '@craft-ts/core';

        state('counter', 0, ({ state }) => ({
          doubled: computed(() => state() * 2),
          tripled: computed(() => state() * 3, { equal: Object.is }),
          isOdd: craftComputed(() => state() % 2 === 1),
          isEven: craftComputed('even', () => state() % 2 === 0),
        }));
      `,
      ts`
        import { craftComputed, state } from '@craft-ts/core';

        state('counter', 0, function* ({ state }) {
          yield* craftComputed('doubled', () => state() * 2);
          yield* craftComputed('tripled', () => state() * 3, { equal: Object.is });
          yield* craftComputed('isOdd', () => state() % 2 === 1);
          yield* craftComputed('isEven', () => state() % 2 === 0);
        });
      `,
    );
  });

  it('keeps Angular computed imported while something else uses it', () => {
    const result = migrate(ts`
      import { computed } from '@angular/core';
      import { state } from '@craft-ts/core';

      const outside = computed(() => 1);
      state('counter', 0, ({ state }) => ({
        doubled: computed(() => state() * 2),
      }));
    `);
    expect(result.text).toContain("import { computed } from '@angular/core';");
    expect(result.text).toContain(
      "yield* craftComputed('doubled', () => state() * 2);",
    );
    expect(result.text).toContain(
      "import { state, craftComputed } from '@craft-ts/core';",
    );
  });

  it('renames named primitives to their key and exposes everything else', () => {
    expectMigration(
      ts`
        import { craftUse, mutation, state } from '@craft-ts/core';

        const limit = 10;
        const items = signal([]);
        state('counter', 0, (ctx) => ({
          history: craftUse(state('h', [] as number[])),
          save: craftUse(mutation('saveCounter', { method: save })),
          limit,
          items,
          nested: { a: 1 },
          doubled: craftUse(otherGen()),
          'kebab-key': 1,
          bus$: source$('bus'),
        }));
      `,
      ts`
        import { craftUse, mutation, state, craftExpose } from '@craft-ts/core';

        const limit = 10;
        const items = signal([]);
        state('counter', 0, function* (ctx) {
          yield* state('history', [] as number[]);
          yield* mutation('save', { method: save });
          yield* craftExpose('limit', limit);
          yield* craftExpose('items', items);
          yield* craftExpose('nested', { a: 1 });
          yield* craftExpose('doubled', craftUse(otherGen()));
          yield* craftExpose('kebab-key', 1);
          yield* source$('bus$');
        });
      `,
    );
  });

  it('keeps the statements of a block body and replaces the tail return', () => {
    expectMigration(
      ts`
        import { query } from '@craft-ts/core';

        export const user = query(
          'user',
          { params: () => 1, loader: load },
          ({ reload }) => {
            const every = 1_000;
            // reload periodically
            const timer = setInterval(() => reload(), every);
            return {
              stop: () => clearInterval(timer),
              every,
            };
          },
        );
      `,
      ts`
        import { query, craftExpose, craftMethod } from '@craft-ts/core';

        export const user = query(
          'user',
          { params: () => 1, loader: load },
          function* ({ reload }) {
            const every = 1_000;
            // reload periodically
            const timer = setInterval(() => reload(), every);
            yield* craftMethod('stop', () => clearInterval(timer));
            yield* craftExpose('every', every);
          },
        );
      `,
    );
  });

  it('converts an insertion that returns nothing, and an empty object', () => {
    expectMigration(
      ts`
        import { asyncProcess, state } from '@craft-ts/core';

        state('a', 0, ({ state }) => {
          console.log(state());
        });
        asyncProcess('b', { method: run }, () => ({}));
      `,
      ts`
        import { asyncProcess, state } from '@craft-ts/core';

        state('a', 0, function* ({ state }) {
          console.log(state());
        });
        asyncProcess('b', { method: run }, function* () {});
      `,
    );
  });

  it('rewrites a generator insertion: named yields not returned become private', () => {
    expectMigration(
      ts`
        import { craftMethod, state } from '@craft-ts/core';

        state('counter', 0, function* ({ update }) {
          const api = yield* Api();
          const inc = yield* craftMethod('inc', () => update((c) => c + 1));
          const dec = yield* craftMethod('decrement', () => update((c) => c - 1));
          const hidden = yield* craftMethod('hidden', () => inc());
          yield* craftEffect('log', () => console.log('x'));
          return {
            inc,
            dec,
            api,
            run: () => hidden(),
          };
        });
      `,
      ts`
        import { craftMethod, state, craftExpose, craftPrivate } from '@craft-ts/core';

        state('counter', 0, function* ({ update }) {
          const api = yield* craftPrivate(Api());
          const inc = yield* craftMethod('inc', () => update((c) => c + 1));
          const dec = yield* craftMethod('dec', () => update((c) => c - 1));
          const hidden = yield* craftPrivate(craftMethod('hidden', () => inc()));
          yield* craftPrivate(craftEffect('log', () => console.log('x')));
          yield* craftExpose('api', api);
          yield* craftMethod('run', () => hidden());
        });
      `,
    );
  });

  it('turns craftPipe insertions into a yielded pipe and rewrites its members', () => {
    expectMigration(
      ts`
        import { craftPipe, insertSelect, state } from '@craft-ts/core';

        state('user', { name: '' }, (ctx) =>
          craftPipe(
            ctx,
            ({ state }) => ({ upper: () => state().name.toUpperCase() }),
            insertSelect('name', ({ set }) => ({ clear: () => set('') })),
            withLogger,
          ),
        );
        state('other', 0, function* (ctx) {
          const ready = true;
          return craftPipe(ctx, () => ({ ready }));
        });
      `,
      ts`
        import { craftPipe, insertSelect, state, craftExpose, craftMethod } from '@craft-ts/core';

        state('user', { name: '' }, function* (ctx) {
          yield* craftPipe(
              ctx,
              function* ({ state }) {
                yield* craftMethod('upper', () => state().name.toUpperCase());
              },
              insertSelect('name', function* ({ set }) {
                yield* craftMethod('clear', () => set(''));
              }),
              withLogger,
            );
        },
        );
        state('other', 0, function* (ctx) {
          const ready = true;
          yield* craftPipe(ctx, function* () {
            yield* craftExpose('ready', ready);
          });
        });
      `,
    );
  });

  it('rewrites the members of the typed pipes and nested insertSelect', () => {
    expectMigration(
      ts`
        import {
          insertQueryParamsPipe,
          insertQueryPipe,
          insertSelect,
          insertStateMachinePipe,
          insertStatePipe,
        } from '@craft-ts/core';

        export const a = insertStatePipe(
          ({ state }) => ({ value: state }),
          ({ insertions }) => ({ again: insertions.value }),
        );
        export const b = insertQueryPipe(() => ({ x: 1 }));
        export const c = insertQueryParamsPipe(() => ({ y: 2 }));
        export const d = insertStateMachinePipe(() => ({ z: 3 }));
        export const e = insertSelect('a', insertSelect('b', () => ({ deep: 4 })));
      `,
      ts`
        import {
          insertQueryParamsPipe,
          insertQueryPipe,
          insertSelect,
          insertStateMachinePipe,
          insertStatePipe,
          craftExpose,
        } from '@craft-ts/core';

        export const a = insertStatePipe(
          function* ({ state }) {
            yield* craftExpose('value', state);
          },
          function* ({ insertions }) {
            yield* craftExpose('again', insertions.value);
          },
        );
        export const b = insertQueryPipe(function* () {
          yield* craftExpose('x', 1);
        });
        export const c = insertQueryParamsPipe(function* () {
          yield* craftExpose('y', 2);
        });
        export const d = insertStateMachinePipe(function* () {
          yield* craftExpose('z', 3);
        });
        export const e = insertSelect('a', insertSelect('b', function* () {
          yield* craftExpose('deep', 4);
        }));
      `,
    );
  });

  it('finds the insertion argument of every insertion-taking primitive', () => {
    const result = migrate(ts`
      import {
        asyncProcess,
        craftStateMachine,
        insertByIdentifierQuery,
        insertForm,
        insertSelectFormTree,
        insertSelectResource,
        mutation,
        query,
        queryParams,
      } from '@craft-ts/core';

      query('q', config, () => ({ q: 1 }), () => ({ q2: 1 }));
      mutation('m', config, () => ({ m: 1 }));
      asyncProcess('a', config, () => ({ a: 1 }));
      queryParams('p', { state: {} }, () => ({ p: 1 }));
      insertByIdentifierQuery(() => ({ byId: 1 }));
      insertForm({ parallel: true }, () => ({ f: 1 }));
      insertSelectFormTree('tree', () => ({ t: 1 }));
      insertSelectResource('r', () => ({ r: 1 }));
      craftStateMachine('named', () => ({}), transitions, (s) => s, () => ({ sm: 1 }));
      craftStateMachine(() => ({}), transitions, (s) => s, () => ({ sm2: 1 }));
    `);
    for (const key of [
      'q',
      'q2',
      'm',
      'a',
      'p',
      'byId',
      'f',
      't',
      'r',
      'sm',
      'sm2',
    ]) {
      expect(result.text).toContain(`yield* craftExpose('${key}', 1);`);
    }
    // The state machine context factories / current-step functions are not insertions.
    expect(result.text).toContain(
      "craftStateMachine('named', () => ({}), transitions, (s) => s, function* () {",
    );
    expect(result.text).toContain(
      'craftStateMachine(() => ({}), transitions, (s) => s, function* () {',
    );
    expect(result.legacyBefore).toBe(11);
    expect(result.legacyAfter).toBe(0);
  });

  it('keeps type parameters, destructuring and the function name; drops the return type with a notice', () => {
    const result = migrate(ts`
      import { state } from '@craft-ts/core';

      state('a', 0, function named<T>({ state }: Ctx<T>): Api {
        return { value: state };
      });
      state('b', 0, <T,>(ctx: Ctx<T>) => ({ ctx }));
    `);
    expect(result.text).toBe(ts`
      import { state, craftExpose } from '@craft-ts/core';

      state('a', 0, function* named<T>({ state }: Ctx<T>) {
        yield* craftExpose('value', state);
      });
      state('b', 0, function* <T>(ctx: Ctx<T>) {
        yield* craftExpose('ctx', ctx);
      });
    `);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'INSERTION_REVIEW',
        manual: false,
        line: 3,
      }),
    ]);
  });

  it('keeps the comments of the returned object', () => {
    expectMigration(
      ts`
        import { state } from '@craft-ts/core';

        state('a', 0, ({ set }) => ({
          // Resets the counter.
          reset: () => set(0), // trailing
          /** Sets to one. */
          one: () => set(1),
          // the end
        }));
      `,
      ts`
        import { state, craftMethod } from '@craft-ts/core';

        state('a', 0, function* ({ set }) {
          // Resets the counter.
          yield* craftMethod('reset', () => set(0)); // trailing
          /** Sets to one. */
          yield* craftMethod('one', () => set(1));
          // the end
        });
      `,
    );
  });

  it('re-indents multi-line values moved out of a return', () => {
    expectMigration(
      ts`
        import { state } from '@craft-ts/core';

        state('a', 0, function* ({ set }) {
          const x = yield* Thing();
          return {
            reset: () => {
              set(0);
            },
          };
        });
      `,
      ts`
        import { state, craftMethod, craftPrivate } from '@craft-ts/core';

        state('a', 0, function* ({ set }) {
          const x = yield* craftPrivate(Thing());
          yield* craftMethod('reset', () => {
            set(0);
          });
        });
      `,
    );
  });

  it('leaves new-style insertions, identifiers and helper calls alone', () => {
    const input = ts`
      import { craftMethod, insertStoragePersister, state } from '@craft-ts/core';

      state('a', 0, function* ({ set }) {
        yield* craftMethod('reset', () => set(0));
      });
      state('b', 0, insertStoragePersister({ key: 'b' }), myInsertion);
    `;
    const result = migrate(input);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(input);
    expect(result.legacyBefore).toBe(0);
  });

  it('ignores same-named functions imported from another library', () => {
    const input = ts`
      import { query } from 'some-sql-lib';

      query('select 1', [], (row) => ({ id: row.id }));
    `;
    expect(migrate(input).changed).toBe(false);
  });
});

describe('insertions migration — manual cases', () => {
  const manual = (input: string) => {
    const result = migrate(input);
    return {
      result,
      messages: result.diagnostics
        .filter((item) => item.manual)
        .map((item) => `${item.line}: ${item.message}`),
    };
  };

  it('reports spreads, several returns, early returns, odd returns and leaves them unchanged', () => {
    const input = ts`
      import { state } from '@craft-ts/core';

      state('a', 0, (ctx) => ({ ...base, b: 1 }));
      state('b', 0, (ctx) => {
        if (ctx.x) return { a: 1 };
        return { b: 2 };
      });
      state('c', 0, function (ctx) {
        for (const x of xs) {
          if (x) return { x };
        }
      });
      state('d', 0, (ctx) => helper(ctx));
      state('e', 0, function* (ctx) {
        const api = yield* Api();
        return api;
      });
    `;
    const { result, messages } = manual(input);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(input);
    expect(messages).toEqual([
      '3: the returned object spreads "...base"; yield its members one by one.',
      '4: the insertion has several `return` statements.',
      '8: the insertion returns before its last statement.',
      '13: the insertion returns a call (helper(ctx)), which cannot be turned into yields.',
      '14: the insertion returns "api", which cannot be turned into yields.',
    ]);
    expect(result.legacyAfter).toBe(5);
  });

  it('reports this, async insertions, accessors and computed keys', () => {
    const { result, messages } = manual(ts`
      import { state } from '@craft-ts/core';

      class Store {
        counter = state('a', 0, (ctx) => ({ owner: this }));
      }
      state('b', 0, async (ctx) => ({ x: 1 }));
      state('c', 0, (ctx) => ({ get value() { return 1; } }));
      state('d', 0, (ctx) => ({ [key]: 1 }));
      state('e', 0, (ctx) => ({ self() { return this; } }));
    `);
    expect(result.changed).toBe(false);
    expect(messages).toEqual([
      '4: this arrow insertion reads `this` / `arguments`, which a function* would rebind.',
      '6: an async insertion cannot be a generator.',
      '7: the accessor "value" cannot be yielded.',
      '8: the computed key of "[key]: 1" cannot become a yielded name.',
      '9: the method "self" reads `this` (the returned object), which no longer exists.',
    ]);
  });

  it('still rewrites the inner insertions of a manual one', () => {
    const { result, messages } = manual(ts`
      import { state } from '@craft-ts/core';

      state('a', 0, (ctx) => ({
        ...base,
        child: craftUse(state('c', 0, () => ({ x: 1 }))),
      }));
    `);
    expect(messages).toHaveLength(1);
    expect(result.text).toContain("state('c', 0, function* () {");
    expect(result.text).toContain('...base,');
  });
});

describe('insertions migration — imports', () => {
  it('imports the added helpers from @craft-ts/core, not from a local barrel', () => {
    const result = migrate(ts`
      import { state } from '../craft';

      state('a', 0, () => ({ f: () => 1, v: 1 }));
    `);
    expect(result.text).toContain(
      "import { state } from '../craft';\nimport { craftExpose, craftMethod } from '@craft-ts/core';",
    );
  });

  it('adds a @craft-ts/core import when none provides craft-ts', () => {
    const result = migrate(ts`
      import { signal } from '@angular/core';

      state('a', 0, () => ({ v: 1 }));
    `);
    expect(result.text).toBe(ts`
      import { signal } from '@angular/core';
      import { craftExpose } from '@craft-ts/core';

      state('a', 0, function* () {
        yield* craftExpose('v', 1);
      });
    `);
  });

  it('adds to a multi-line import, one specifier per line', () => {
    const result = migrate(ts`
      import {
        craftUse,
        state,
      } from '@craft-ts/core';

      state('a', 0, () => ({ f: () => 1, c: craftUse(state('x', 1)) }));
    `);
    expect(result.text).toBe(ts`
      import {
        state,
        craftMethod,
      } from '@craft-ts/core';

      state('a', 0, function* () {
        yield* craftMethod('f', () => 1);
        yield* state('c', 1);
      });
    `);
  });

  it('imports from the defining files inside libs/core/src/lib', () => {
    const result = migrateInsertionsInText(
      ts`
        import { state } from './state';

        state('a', 0, () => ({ f: () => 1, v: 1 }));
      `,
      { fileName: '/repo/libs/core/src/lib/thing.spec.ts' },
    );
    expect(result.text).toContain(
      "import { craftMethod } from './craft-method';",
    );
    expect(result.text).toContain(
      "import { craftExpose } from './craft-primitive-gen';",
    );

    const nested = migrateInsertionsInText(
      ts`
        import { craftExpose } from '../craft-primitive-gen';
        import { state } from '../state';

        state('a', 0, () => ({ f: () => 1, v: 1 }));
      `,
      { fileName: '/repo/libs/core/src/lib/form/thing.ts' },
    );
    expect(nested.text).toContain(
      "import { craftExpose } from '../craft-primitive-gen';\nimport { state } from '../state';\nimport { craftMethod } from '../craft-method';",
    );
  });
});

describe('insertions migration — markdown', () => {
  it('rewrites ts / typescript fences, keeps the rest and skips fences that do not parse', () => {
    const input = [
      '# Counter',
      '',
      '```ts',
      "state('counter', 0, ({ set }) => ({",
      '  reset: () => set(0),',
      '}));',
      '```',
      '',
      '- in a list:',
      '',
      '  ```typescript',
      "  import { state } from '@craft-ts/core';",
      '',
      "  state('a', 0, () => ({ v: 1 }));",
      '  ```',
      '',
      '```ts',
      "state('elided', 0, () => ({ … }));",
      '```',
      '',
      '```js',
      "state('js', 0, () => ({ v: 1 }));",
      '```',
      '',
    ].join('\n');
    const result = migrateInsertionsInMarkdown(input, '/docs/counter.md');
    expect(result.text).toBe(
      [
        '# Counter',
        '',
        '```ts',
        "state('counter', 0, function* ({ set }) {",
        "  yield* craftMethod('reset', () => set(0));",
        '});',
        '```',
        '',
        '- in a list:',
        '',
        '  ```typescript',
        "  import { state, craftExpose } from '@craft-ts/core';",
        '',
        "  state('a', 0, function* () {",
        "    yield* craftExpose('v', 1);",
        '  });',
        '  ```',
        '',
        '```ts',
        "state('elided', 0, () => ({ … }));",
        '```',
        '',
        '```js',
        "state('js', 0, () => ({ v: 1 }));",
        '```',
        '',
      ].join('\n'),
    );
    expect(result.legacyBefore).toBe(2);
    // The fence that does not parse is flagged for a manual look.
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'INSERTION_REVIEW',
        filePath: '/docs/counter.md',
        line: 17,
        manual: false,
      }),
    ]);
  });

  it('reports manual snippets at their markdown line', () => {
    const result = migrateInsertionsInMarkdown(
      ['Intro', '', '```ts', "state('a', 0, () => ({ ...base }));", '```'].join(
        '\n',
      ),
      '/docs/a.md',
    );
    expect(result.changed).toBe(false);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'INSERTION_MANUAL',
        filePath: '/docs/a.md',
        line: 4,
      }),
    ]);
  });
});

// --- the command -------------------------------------------------------------------

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'craft-insertions-'));
  temporaryDirectories.push(root);
  await Promise.all(
    Object.entries({ 'tsconfig.json': '{}', ...files }).map(
      async ([path, contents]) => {
        const fullPath = join(root, path);
        await mkdir(dirname(fullPath), { recursive: true });
        await writeFile(fullPath, contents, 'utf8');
      },
    ),
  );
  return root;
}

const COUNTER = ts`
  import { state } from '@craft-ts/core';

  export const counter = state('counter', 0, ({ set }) => ({
    reset: () => set(0),
  }));
`;

const MANUAL = ts`
  import { state } from '@craft-ts/core';

  export const other = state('other', 0, (ctx) => ({ ...base }));
`;

describe('runInsertionsMigration', () => {
  it('dry-runs by default and reports what it would do', async () => {
    const root = await fixture({ 'src/counter.ts': COUNTER });
    const logs: string[] = [];
    const result = await runInsertionsMigration({
      rootDir: root,
      log: (message) => logs.push(message),
    });
    expect(result.changedFiles).toEqual([join(root, 'src/counter.ts')]);
    expect(await readFile(join(root, 'src/counter.ts'), 'utf8')).toBe(COUNTER);
    expect(result.legacyInsertions).toBe(1);
    expect(result.remainingLegacyInsertions).toBe(1);
    expect(logs[0]).toMatch(/^Would migrate 1 file\(s\)/);
  });

  it('writes with --write, and --check passes once only manual work is left', async () => {
    const root = await fixture({
      'src/counter.ts': COUNTER,
      'src/other.ts': MANUAL,
    });
    const result = await runInsertionsMigration({
      rootDir: root,
      write: true,
      eslint: false,
      check: true,
      log: () => undefined,
    });
    expect(await readFile(join(root, 'src/counter.ts'), 'utf8')).toContain(
      "yield* craftMethod('reset', () => set(0));",
    );
    expect(await readFile(join(root, 'src/other.ts'), 'utf8')).toBe(MANUAL);
    expect(result.remainingLegacyInsertions).toBe(1);
    expect(result.exitCode).toBe(1);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: 'INSERTION_MANUAL',
        filePath: join(root, 'src/other.ts'),
        line: 3,
        manual: true,
      }),
    ]);
  });

  it('fails with --fail-on-manual, prints JSON, writes a JSON report', async () => {
    const root = await fixture({ 'src/other.ts': MANUAL });
    const logs: string[] = [];
    const jsonFilePath = join(root, 'report/insertions.json');
    const result = await runInsertionsMigration({
      rootDir: root,
      failOnManual: true,
      json: true,
      jsonFilePath,
      log: (message) => logs.push(message),
    });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(logs[0]!).diagnostics).toHaveLength(1);
    expect(JSON.parse(await readFile(jsonFilePath, 'utf8')).exitCode).toBe(1);
  });

  it('only migrates the files given on the command line', async () => {
    const root = await fixture({
      'src/counter.ts': COUNTER,
      'src/copy.ts': COUNTER,
    });
    const result = await runInsertionsMigration({
      rootDir: root,
      files: ['src/copy.ts'],
      write: true,
      eslint: false,
      log: () => undefined,
    });
    expect(result.changedFiles).toEqual([join(root, 'src/copy.ts')]);
    expect(await readFile(join(root, 'src/counter.ts'), 'utf8')).toBe(COUNTER);
  });

  it('reports helpers of the project that still build old-style insertions', async () => {
    const root = await fixture({
      'src/helpers.ts': ts`
        export function withReset(initial: number) {
          return ({ set }: any) => ({ reset: () => set(initial) });
        }
        export const insertLabel = (label: string) => (ctx: any) => ({ label });
        export const named = (ctx: any) => ({ x: 1 });
        export const modern = () => function* (ctx: any) {};
      `,
      'src/use.ts': ts`
        import { state } from '@craft-ts/core';
        import { named, withReset, modern } from './helpers';

        state('a', 0, withReset(0), named, modern());
      `,
    });
    const result = await runInsertionsMigration({
      rootDir: root,
      log: () => undefined,
    });
    expect(
      result.diagnostics.map((item) => [
        item.code,
        item.filePath,
        item.line,
        item.message,
      ]),
    ).toEqual([
      [
        'INSERTION_HELPER_MANUAL',
        join(root, 'src/helpers.ts'),
        1,
        expect.stringContaining('"withReset" returns an old-style insertion'),
      ],
      [
        'INSERTION_HELPER_MANUAL',
        join(root, 'src/helpers.ts'),
        4,
        expect.stringContaining('"insertLabel" returns'),
      ],
      [
        'INSERTION_HELPER_MANUAL',
        join(root, 'src/helpers.ts'),
        5,
        expect.stringContaining('"named" is an old-style insertion'),
      ],
    ]);
  });

  it('rewrites markdown fences with --markdown, and listed .md files', async () => {
    const markdown = [
      '```ts',
      "state('a', 0, () => ({ v: 1 }));",
      '```',
      '',
    ].join('\n');
    const root = await fixture({
      'docs/a.md': markdown,
      'docs/b.md': markdown,
      'node_modules/pkg/c.md': markdown,
    });
    const without = await runInsertionsMigration({
      rootDir: root,
      write: true,
      log: () => undefined,
    });
    expect(without.changedFiles).toEqual([]);

    const listed = await runInsertionsMigration({
      rootDir: root,
      files: ['docs/b.md'],
      write: true,
      log: () => undefined,
    });
    expect(listed.changedFiles).toEqual([join(root, 'docs/b.md')]);

    const all = await runInsertionsMigration({
      rootDir: root,
      markdown: true,
      write: true,
      log: () => undefined,
    });
    expect(all.changedFiles).toEqual([join(root, 'docs/a.md')]);
    expect(await readFile(join(root, 'docs/a.md'), 'utf8')).toBe(
      [
        '```ts',
        "state('a', 0, function* () {",
        "  yield* craftExpose('v', 1);",
        '});',
        '```',
        '',
      ].join('\n'),
    );
    expect(await readFile(join(root, 'node_modules/pkg/c.md'), 'utf8')).toBe(
      markdown,
    );
  });
});

// --- semantics -----------------------------------------------------------------
//
// A minimal stand-in for the craft-ts runtime: it runs every insertion given
// to `state(...)` and tells the API it gives. An old-style insertion's API is
// the object it returns; a new-style one's is what it exposes by yielding.

const EXPOSE = Symbol('expose');

function* craftExposeStub(name: string, value: unknown) {
  yield { [EXPOSE]: true, name, ref: value };
  return value;
}

function* craftPrivateStub(generator: Generator<unknown, unknown, unknown>) {
  let current = generator.next();
  while (!current.done) {
    const value = current.value as Record<PropertyKey, unknown> | undefined;
    current = generator.next(
      yield value && value[EXPOSE] ? { privateExposure: value['name'] } : value,
    );
  }
  return current.value;
}

function insertionApis(
  code: string,
  context: Record<string, unknown> = {},
): Array<Record<string, unknown>> {
  const { outputText } = morphTs.transpileModule(code, {
    compilerOptions: {
      module: morphTs.ModuleKind.CommonJS,
      target: morphTs.ScriptTarget.ES2022,
    },
  });
  const insertions: Array<(context: unknown) => unknown> = [];
  const core = {
    state: (_name: string, _config: unknown, ...rest: never[]) => {
      insertions.push(...rest);
    },
    craftExpose: craftExposeStub,
    craftPrivate: craftPrivateStub,
    craftMethod: craftExposeStub,
    craftComputed: craftExposeStub,
    // Angular's `computed` (every module resolves to this stand-in).
    computed: (derive: () => unknown) => derive,
    // A listener: subscribes, yields nothing.
    on$: function* () {
      return undefined;
    },
  };
  new Function('require', 'exports', outputText)(() => core, {});
  return insertions.map((insertion) => {
    const result = insertion(context) as
      | Generator<unknown, unknown, unknown>
      | Record<string, unknown>;
    if (typeof (result as Generator)?.next !== 'function') {
      return { ...(result as Record<string, unknown>) };
    }
    const generator = result as Generator<unknown, unknown, unknown>;
    const exposed: Record<string, unknown> = {};
    let current = generator.next();
    while (!current.done) {
      const value = current.value as Record<PropertyKey, unknown> | undefined;
      if (value?.[EXPOSE]) exposed[value['name'] as string] = value['ref'];
      current = generator.next(value?.['ref']);
    }
    // A new-style insertion never returns: its legacy return was its API.
    return current.value === undefined
      ? exposed
      : { ...(current.value as Record<string, unknown>) };
  });
}

describe('insertions migration — review regressions', () => {
  it('keeps multi-line template literals byte-identical when re-indenting', () => {
    const input = [
      "import { state } from '@craft-ts/core';",
      '',
      "state('template', 0, () => ({ text: `first",
      'second`, run: () => {',
      '  return `a',
      '    b ${1} c',
      'd`;',
      "}, quoted: 'x\\",
      "y' }));",
      '',
    ].join('\n');
    const result = expectMigration(
      input,
      [
        "import { state, craftExpose, craftMethod } from '@craft-ts/core';",
        '',
        "state('template', 0, function* () {",
        "  yield* craftExpose('text', `first",
        'second`);',
        "  yield* craftMethod('run', () => {",
        '    return `a',
        '    b ${1} c',
        'd`;',
        '  });',
        "  yield* craftExpose('quoted', 'x\\",
        "y');",
        '});',
        '',
      ].join('\n'),
    );
    const [before] = insertionApis(input);
    const [after] = insertionApis(result.text);
    expect(after!['text']).toBe('first\nsecond');
    expect(after!['quoted']).toBe('xy');
    expect((after!['run'] as () => string)()).toBe('a\n    b 1 c\nd');
    expect((after!['run'] as () => string)()).toBe(
      (before!['run'] as () => string)(),
    );
    expect(after!['text']).toBe(before!['text']);
  });

  it('keeps the template text when a property is moved out of a deeper return', () => {
    const input = [
      "import { state } from '@craft-ts/core';",
      '',
      "state('template', 0, function* () {",
      '  return {',
      '    text: `first',
      '      second`,',
      '  };',
      '});',
      '',
    ].join('\n');
    const result = expectMigration(
      input,
      [
        "import { state, craftExpose } from '@craft-ts/core';",
        '',
        "state('template', 0, function* () {",
        "  yield* craftExpose('text', `first",
        '      second`);',
        '});',
        '',
      ].join('\n'),
    );
    expect(insertionApis(input)).toEqual([{ text: 'first\n      second' }]);
    expect(insertionApis(result.text)).toEqual([
      { text: 'first\n      second' },
    ]);
  });

  it('does not reuse the yield of a reassigned `let` binding as the exposure', () => {
    const input = ts`
      import { craftExpose, state } from '@craft-ts/core';

      state('answer', 0, function* () {
        let answer = yield* craftExpose('original', 1);
        answer = 2;
        return { answer };
      });
    `;
    const result = expectMigration(
      input,
      ts`
        import { craftExpose, state, craftPrivate } from '@craft-ts/core';

        state('answer', 0, function* () {
          let answer = yield* craftPrivate(craftExpose('original', 1));
          answer = 2;
          yield* craftExpose('answer', answer);
        });
      `,
    );
    expect(insertionApis(input)).toEqual([{ answer: 2 }]);
    expect(insertionApis(result.text)).toEqual([{ answer: 2 }]);
  });

  it('privatises named yields nested in control flow that the return did not expose', () => {
    const input = ts`
      import { craftExpose, craftMethod, state } from '@craft-ts/core';

      state('flow', 0, function* () {
        const visible = yield* craftMethod('visible', () => 1);
        if (true) {
          yield* craftExpose('hidden', 42);
        } else {
          for (const x of [1]) yield* craftExpose('looped', x);
        }
        try {
          const inner = yield* craftMethod('inner', () => 2);
        } finally {
          const callback = function* () {
            yield* craftExpose('nested', 1);
          };
        }
        return { visible, also: 1 };
      });
    `;
    const result = expectMigration(
      input,
      ts`
        import { craftExpose, craftMethod, state, craftPrivate } from '@craft-ts/core';

        state('flow', 0, function* () {
          const visible = yield* craftMethod('visible', () => 1);
          if (true) {
            yield* craftPrivate(craftExpose('hidden', 42));
          } else {
            for (const x of [1]) yield* craftPrivate(craftExpose('looped', x));
          }
          try {
            const inner = yield* craftPrivate(craftMethod('inner', () => 2));
          } finally {
            const callback = function* () {
              yield* craftExpose('nested', 1);
            };
          }
          yield* craftExpose('also', 1);
        });
      `,
    );
    const [before] = insertionApis(input);
    const [after] = insertionApis(result.text);
    expect(Object.keys(after!).sort()).toEqual(['also', 'visible']);
    expect(Object.keys(after!).sort()).toEqual(Object.keys(before!).sort());
  });

  it('resolves aliased and namespace imports of insertion-taking primitives', () => {
    const aliased = expectMigration(
      ts`
        import { state as makeState } from '@craft-ts/core';

        makeState('x', 0, () => ({ label: 'x' }));
      `,
      ts`
        import { state as makeState, craftExpose } from '@craft-ts/core';

        makeState('x', 0, function* () {
          yield* craftExpose('label', 'x');
        });
      `,
    );
    expect(aliased.legacyBefore).toBe(1);

    const namespaced = expectMigration(
      ts`
        import * as craft from '@craft-ts/core';

        craft.state('x', 0, () => ({ label: 'x', child: craft.craftUse(craft.state('c', 1)) }));
      `,
      ts`
        import * as craft from '@craft-ts/core';

        craft.state('x', 0, function* () {
          yield* craft.craftExpose('label', 'x');
          yield* craft.state('child', 1);
        });
      `,
    );
    expect(namespaced.legacyBefore).toBe(1);

    // Same-named calls of another library stay ignored, aliased or not.
    expect(
      migrate(ts`
        import * as sql from 'some-sql-lib';
        import { query as q } from 'some-sql-lib';

        sql.query('select 1', [], (row) => ({ id: row.id }));
        q('select 1', [], (row) => ({ id: row.id }));
      `).changed,
    ).toBe(false);
  });

  it('migrates the insertion of insertQuerySelect, insertMutationSelect, insertAsyncProcessSelect and makeFormTreeInsert', () => {
    const result = migrate(ts`
      import {
        insertAsyncProcessSelect,
        insertMutationSelect,
        insertQuerySelect,
        makeFormTreeInsert,
      } from '@craft-ts/core';

      insertQuerySelect('a', () => ({ q: 1 }));
      insertMutationSelect('b', () => ({ m: 1 }));
      insertAsyncProcessSelect('c', () => ({ p: 1 }));
      makeFormTreeInsert('User', need, () => ({ t: 1 }));
    `);
    for (const key of ['q', 'm', 'p', 't']) {
      expect(result.text).toContain(`yield* craftExpose('${key}', 1);`);
    }
    expect(result.legacyBefore).toBe(4);
    expect(result.legacyAfter).toBe(0);
  });

  it('--check counts aliased and namespace insertions as remaining', async () => {
    const root = await fixture({
      'src/aliased.ts': ts`
        import { state as makeState } from '@craft-ts/core';
        import * as craft from '@craft-ts/core';

        makeState('x', 0, () => ({ label: 'x' }));
        craft.insertQuerySelect('y', () => ({ label: 'y' }));
      `,
    });
    const result = await runInsertionsMigration({
      rootDir: root,
      check: true,
      log: () => undefined,
    });
    expect(result.remainingLegacyInsertions).toBe(2);
    expect(result.exitCode).toBe(1);
  });

  it('imports the helpers from @craft-ts/core, never from @craft-ts/effect', () => {
    expect(
      migrate(ts`
        import { queryEffect } from '@craft-ts/effect';

        queryEffect('q', config, () => ({ v: 1 }));
      `).text,
    ).toBe(ts`
      import { queryEffect } from '@craft-ts/effect';
      import { craftExpose } from '@craft-ts/core';

      queryEffect('q', config, function* () {
        yield* craftExpose('v', 1);
      });
    `);
    expect(
      migrate(ts`
        import { queryEffect } from '@craft-ts/effect';
        import { craftUse } from '@craft-ts/core';

        queryEffect('q', config, () => ({ v: 1, f: () => 1 }));
        craftUse(x);
      `).text,
    ).toContain(
      "import { craftUse, craftExpose, craftMethod } from '@craft-ts/core';",
    );
  });

  // Before, an insertion with a return exposed ONLY the returned object:
  // nothing it yielded. Every other delegation has to stay private.
  it('keeps private what a helper yields (reviewer repro)', () => {
    const input = ts`
      import { craftExpose, state } from '@craft-ts/core';

      function* helper() {
        yield* craftExpose('hidden', 1);
      }

      state('example', 0, function* () {
        yield* helper();
        return { value: 1 };
      });
    `;
    const result = expectMigration(
      input,
      ts`
        import { craftExpose, state, craftPrivate } from '@craft-ts/core';

        function* helper() {
          yield* craftExpose('hidden', 1);
        }

        state('example', 0, function* () {
          yield* craftPrivate(helper());
          yield* craftExpose('value', 1);
        });
      `,
    );
    expect(result.diagnostics).toEqual([]);
    expect(insertionApis(input)).toEqual([{ value: 1 }]);
    expect(insertionApis(result.text)).toEqual([{ value: 1 }]);
  });

  it('keeps private a conditional or a variable delegation, never a context reader nor a listener', () => {
    const input = ts`
      import { craftExpose, craftMethod, on$, state } from '@craft-ts/core';

      const flag = true;
      const someGenerator = (function* () {
        yield* craftExpose('leaked', 1);
      })();

      state('example', 0, function* ({ current, insertions }) {
        yield* (flag ? craftMethod('secret', () => 2) : craftMethod('alt', () => 3));
        yield* someGenerator;
        const value = yield* current();
        yield* insertions.reset();
        yield* on$(reset$, () => undefined);
        return { value: () => value };
      });
    `;
    const result = expectMigration(
      input,
      ts`
        import { craftExpose, craftMethod, on$, state, craftPrivate } from '@craft-ts/core';

        const flag = true;
        const someGenerator = (function* () {
          yield* craftExpose('leaked', 1);
        })();

        state('example', 0, function* ({ current, insertions }) {
          yield* craftPrivate(flag ? craftMethod('secret', () => 2) : craftMethod('alt', () => 3));
          yield* craftPrivate(someGenerator);
          const value = yield* current();
          yield* insertions.reset();
          yield* on$(reset$, () => undefined);
          yield* craftMethod('value', () => value);
        });
      `,
    );
    expect(result.diagnostics).toEqual([]);
    const context = () => ({
      current: function* () {
        return 5;
      },
      insertions: {
        reset: function* () {
          return undefined;
        },
      },
    });
    const runInput = `const reset$ = undefined;\n${input}`;
    const runOutput = `const reset$ = undefined;\n${result.text}`;
    const [before] = insertionApis(runInput, context());
    const [after] = insertionApis(runOutput, context());
    expect(Object.keys(before!)).toEqual(['value']);
    expect(Object.keys(after!)).toEqual(['value']);
    expect((after!['value'] as () => number)()).toBe(5);
  });

  it('keeps private a delegation nested in the return, not the primitive a key becomes', () => {
    const input = ts`
      import { craftExpose, craftMethod, state } from '@craft-ts/core';

      function* helper() {
        yield* craftExpose('hidden', 1);
        return 3;
      }

      state('example', 0, function* () {
        return {
          total: yield* helper(),
          kept: yield* craftMethod('other', () => 1),
        };
      });
    `;
    const result = expectMigration(
      input,
      ts`
        import { craftExpose, craftMethod, state, craftPrivate } from '@craft-ts/core';

        function* helper() {
          yield* craftExpose('hidden', 1);
          return 3;
        }

        state('example', 0, function* () {
          yield* craftExpose('total', yield* craftPrivate(helper()));
          yield* craftMethod('kept', () => 1);
        });
      `,
    );
    const [before] = insertionApis(input);
    const [after] = insertionApis(result.text);
    expect(Object.keys(before!).sort()).toEqual(['kept', 'total']);
    expect(Object.keys(after!).sort()).toEqual(['kept', 'total']);
    expect(after!['total']).toBe(3);

    // `return yield* craftPipe(...)`: the pipe IS the API.
    expect(
      migrate(ts`
        import { craftPipe, state } from '@craft-ts/core';

        state('piped', 0, function* (context) {
          yield* helper();
          return yield* craftPipe(context, function* () {});
        });
      `).text,
    ).toBe(ts`
      import { craftPipe, state, craftPrivate } from '@craft-ts/core';

      state('piped', 0, function* (context) {
        yield* craftPrivate(helper());
        yield* craftPipe(context, function* () {});
      });
    `);
  });

  it('writes the helpers under the local names the file imports them as', () => {
    const input = ts`
      import { computed } from '@angular/core';
      import {
        craftComputed as derived,
        craftExpose as expose,
        craftMethod as method,
        craftPrivate as hide,
        state,
      } from '@craft-ts/core';

      const debug = true;
      function* helper() {
        yield* expose('hidden', 1);
      }

      state('aliased', 0, function* () {
        const kept = yield* method('kept', () => 1);
        if (debug) {
          yield* method('secret', () => 2);
        }
        yield* helper();
        return { kept, label: 'x', run: () => 1, total: computed(() => 1) };
      });
    `;
    const result = expectMigration(
      input,
      ts`
        import {
          craftComputed as derived,
          craftExpose as expose,
          craftMethod as method,
          craftPrivate as hide,
          state,
        } from '@craft-ts/core';

        const debug = true;
        function* helper() {
          yield* expose('hidden', 1);
        }

        state('aliased', 0, function* () {
          const kept = yield* method('kept', () => 1);
          if (debug) {
            yield* hide(method('secret', () => 2));
          }
          yield* hide(helper());
          yield* expose('label', 'x');
          yield* method('run', () => 1);
          yield* derived('total', () => 1);
        });
      `,
    );
    const [before] = insertionApis(input);
    const [after] = insertionApis(result.text);
    expect(Object.keys(before!).sort()).toEqual([
      'kept',
      'label',
      'run',
      'total',
    ]);
    expect(Object.keys(after!).sort()).toEqual([
      'kept',
      'label',
      'run',
      'total',
    ]);

    // A `@craft-ts/core` namespace import: `craft.craftPrivate(...)`.
    expect(
      migrate(ts`
        import * as craft from '@craft-ts/core';

        craft.state('n', 0, function* () {
          const kept = yield* craft.craftMethod('kept', () => 1);
          yield* craft.craftMethod('secret', () => 2);
          return { kept, run: () => 1 };
        });
      `).text,
    ).toBe(ts`
      import * as craft from '@craft-ts/core';

      craft.state('n', 0, function* () {
        const kept = yield* craft.craftMethod('kept', () => 1);
        yield* craft.craftPrivate(craft.craftMethod('secret', () => 2));
        yield* craft.craftMethod('run', () => 1);
      });
    `);
  });

  it('resolves a callee through its binding at the call site, not its name', () => {
    const input = ts`
      import { state as makeState } from '@craft-ts/core';

      export function build(makeState: (name: string, value: number, map: (row: number) => unknown) => unknown) {
        return makeState('x', 0, (row) => ({ id: row }));
      }
      export function wrap(context: unknown) {
        const craftPipe = (...args: unknown[]) => args;
        return craftPipe(context, () => ({ a: 1 }));
      }
      export function hidden() {
        function source$(name: string) {
          return name;
        }
        return makeState('y', 0, function* () {
          const label = yield* source$('label');
          return { label };
        });
      }
      makeState('z', 0, () => ({ id: 1 }));
    `;
    const result = migrate(input);
    expect(result.diagnostics).toEqual([]);
    expect(result.legacyBefore).toBe(2);
    expect(result.text).toBe(ts`
      import { state as makeState, craftExpose, craftPrivate } from '@craft-ts/core';

      export function build(makeState: (name: string, value: number, map: (row: number) => unknown) => unknown) {
        return makeState('x', 0, (row) => ({ id: row }));
      }
      export function wrap(context: unknown) {
        const craftPipe = (...args: unknown[]) => args;
        return craftPipe(context, () => ({ a: 1 }));
      }
      export function hidden() {
        function source$(name: string) {
          return name;
        }
        return makeState('y', 0, function* () {
          const label = yield* craftPrivate(source$('label'));
          yield* craftExpose('label', label);
        });
      }
      makeState('z', 0, function* () {
        yield* craftExpose('id', 1);
      });
    `);
  });
});
