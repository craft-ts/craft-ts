import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const noInsertionReturnRule = require('./no-insertion-return.cjs');

const tempDirectories: string[] = [];

const NO_RETURN =
  "An insertion cannot return: its API is the named primitives it yields. Remove the return and yield what it exposes instead: yield* craftMethod('name', …), yield* craftComputed('name', …), yield* craftExpose('name', value); wrap what must stay internal in craftPrivate(...).";
const NOT_GENERATOR =
  "An insertion must be a generator function (function* (context) { … }): its API is the named primitives it yields — yield* craftMethod('name', …), yield* craftComputed('name', …), yield* on$(source, callback) for a listener. The craft-migrate-insertions codemod converts an insertion returning an object.";

describe('no-insertion-return', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('accepts insertions that only yield what they expose', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftComputed, craftMethod, craftPipe, insertStatePipe, on$, query, state } from '@craft-ts/core';

        export const counter = state('counter', 0, function* ({ update, set, state }) {
          yield* craftMethod('increment', () => update((count) => count + 1));
          yield* craftComputed('isOdd', function* () {
            return (yield* state()) % 2 === 1;
          });
          yield* on$(reset$, () => set(0));
        });

        export const piped = state(
          'piped',
          0,
          insertStatePipe(
            function* ({ set }) {
              yield* craftMethod('reset', () => set(0));
            },
            function* ({ insertions }) {
              yield* craftMethod('resetTwice', function* () {
                yield* insertions.reset();
                return yield* insertions.reset();
              });
            },
          ),
        );

        export const composed = state('composed', 0, function* (context) {
          yield* craftPipe(context, function* ({ set }) {
            yield* craftMethod('reset', () => set(0));
          });
        });

        export const todos = query('todos', { params: () => true, loader: () => [] }, function* ({ reload }) {
          yield* craftMethod('refresh', () => reload());
        });
      `,
    });

    expect(messages).toEqual([]);
  });

  it('ignores returns of nested functions and non-insertion arguments', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftExpose, query, state } from '@craft-ts/core';

        export const counter = state('counter', () => 0, function* () {
          yield* craftExpose('format', (value: number) => {
            return String(value);
          });
        });

        export const todos = query('todos', {
          params: () => true,
          loader: () => {
            return [];
          },
        });

        export const unnamed = state(() => 0);
      `,
    });

    expect(messages).toEqual([]);
  });

  it('reports an insertion returning an object, without a fix', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/counter.ts': `
import { state } from '@craft-ts/core';

export const counter = state('counter', 0, ({ set }) => ({
  reset: () => set(0),
}));
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([NOT_GENERATOR]);
    expect(output).toBe('');
  });

  it('reports non-generator members of pipes and craftPipe', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftPipe, insertQueryPipe, insertStatePipe, state } from '@craft-ts/core';

        export const counter = state('counter', 0, insertStatePipe(
          ({ set }) => ({ reset: () => set(0) }),
          function* () {},
        ));

        export const composed = state('composed', 0, (context) => craftPipe(context, function ({ set }) {
          return { reset: () => set(0) };
        }));

        export const queryPipe = insertQueryPipe(() => ({}), function* () {});
      `,
    });

    // The arrow handing back the `craftPipe` generator is accepted; its
    // non-generator member is still reported.
    expect(messages).toEqual([NOT_GENERATOR, NOT_GENERATOR, NOT_GENERATOR]);
  });

  it('removes a shorthand return and keeps the unreturned primitives private', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/counter.ts': `
import { craftMethod, state } from '@craft-ts/core';

export const counter = state('counter', 0, function* ({ set }) {
  const reset = yield* craftMethod('reset', () => set(0));
  yield* craftMethod('internal', () => set(1));
  return { reset };
});
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([]);
    expect(output)
      .toBe(`import { craftMethod, state, craftPrivate } from '@craft-ts/core';

export const counter = state('counter', 0, function* ({ set }) {
  const reset = yield* craftMethod('reset', () => set(0));
  yield* craftPrivate(craftMethod('internal', () => set(1)));
});
`);
  });

  it('reports a returned object literal of methods without a fix', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/counter.ts': `
import { craftMethod, mutation } from '@craft-ts/core';

export const save = mutation('save', { method: (value: number) => value, loader: function* () { return 1; } }, function* ({ reset }) {
  return { clear: craftMethod('clear', () => reset()) };
});
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([NO_RETURN]);
    expect(output).toBe('');
  });

  it('checks an insertion declared in the same file and passed by name', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftMethod, insertSelect, state } from '@craft-ts/core';

        const withReset = ({ set }) => ({ reset: () => set(0) });
        function* withClear({ set }) {
          yield* craftMethod('clear', () => set(0));
          return 1;
        }

        export const counter = state('counter', 0, withReset);
        export const other = state('other', 0, withClear);
        export const select = insertSelect('items', withReset);
      `,
    });

    expect(messages).toEqual([NOT_GENERATOR, NO_RETURN]);
  });

  it('keeps private the named primitives yielded inside control flow', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/list.ts': `
import { craftMethod, state } from '@craft-ts/core';

export const list = state('list', [], function* ({ set }) {
  const clear = yield* craftMethod('clear', () => set([]));
  if (debug) {
    yield* craftMethod('internalReset', () => set([]));
  } else {
    for (const key of keys) {
      const value = yield* craftMethod('looped', () => key);
    }
  }
  const helper = function* () {
    yield* craftMethod('nested', () => 1);
  };
  return { clear };
});
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([]);
    expect(output)
      .toBe(`import { craftMethod, state, craftPrivate } from '@craft-ts/core';

export const list = state('list', [], function* ({ set }) {
  const clear = yield* craftMethod('clear', () => set([]));
  if (debug) {
    yield* craftPrivate(craftMethod('internalReset', () => set([])));
  } else {
    for (const key of keys) {
      const value = yield* craftPrivate(craftMethod('looped', () => key));
    }
  }
  const helper = function* () {
    yield* craftMethod('nested', () => 1);
  };
});
`);
  });

  it('does not fix a return of a binding that is not a top-level const', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/answer.ts': `
import { craftExpose, craftMethod, state } from '@craft-ts/core';

export const answer = state('answer', 0, function* () {
  let answer = yield* craftExpose('answer', 1);
  answer = 2;
  return { answer };
});

export const scoped = state('scoped', 0, function* () {
  if (ready) {
    const reset = yield* craftMethod('reset', () => 0);
  }
  return { reset };
});
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([NO_RETURN, NO_RETURN]);
    expect(output).toBe('');
  });

  it('resolves aliased and namespace imports, and the resource select aliases', async () => {
    const { messages } = await lintFixture({
      'src/app/aliases.ts': `
        import { state as makeState, insertQuerySelect, insertMutationSelect, insertAsyncProcessSelect, makeFormTreeInsert } from '@craft-ts/core';
        import * as craft from '@craft-ts/core';
        import * as sql from 'some-sql-lib';

        export const a = makeState('a', 0, () => ({}));
        export const b = craft.state('b', 0, () => ({}));
        export const c = craft.insertSelect('items', () => ({}));
        export const d = insertQuerySelect('d', () => ({}));
        export const e = insertMutationSelect('e', () => ({}));
        export const f = insertAsyncProcessSelect('f', () => ({}));
        export const g = makeFormTreeInsert('User', need, () => ({}));
        export const h = sql.query('select 1', [], (row) => ({ id: row.id }));
      `,
    });

    expect(messages).toEqual(Array(7).fill(NOT_GENERATOR));
  });

  it('keeps private every delegation it cannot prove silent when removing the return', async () => {
    // Before, an insertion with a return exposed ONLY its returned object:
    // what a helper or a conditional yielded was never exposed.
    const { messages, output } = await lintFixture(
      {
        'src/app/example.ts': `
import { craftExpose, craftMethod, on$, state } from '@craft-ts/core';

function* helper() {
  yield* craftExpose('hidden', 1);
}

export const example = state('example', 0, function* ({ state: read, insertions }) {
  const value = yield* craftMethod('value', () => 1);
  yield* helper();
  yield* (flag ? craftMethod('secret', () => 2) : craftMethod('alt', () => 3));
  yield* someGenerator;
  const current = yield* read();
  yield* insertions.reset();
  yield* on$(reset$, () => undefined);
  return { value };
});
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([]);
    expect(output)
      .toBe(`import { craftExpose, craftMethod, on$, state, craftPrivate } from '@craft-ts/core';

function* helper() {
  yield* craftExpose('hidden', 1);
}

export const example = state('example', 0, function* ({ state: read, insertions }) {
  const value = yield* craftMethod('value', () => 1);
  yield* craftPrivate(helper());
  yield* (craftPrivate(flag ? craftMethod('secret', () => 2) : craftMethod('alt', () => 3)));
  yield* craftPrivate(someGenerator);
  const current = yield* read();
  yield* insertions.reset();
  yield* on$(reset$, () => undefined);
});
`);
  });

  it('recognises aliased primitives and reuses the local name of craftPrivate', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/aliased.ts': `
import { craftMethod as method, craftPrivate as hide, state } from '@craft-ts/core';

export const aliased = state('aliased', 0, function* () {
  const kept = yield* method('kept', () => 1);
  if (debug) {
    yield* method('secret', () => 2);
  }
  yield* hide(method('already', () => 3));
  return { kept };
});
`,
        'src/app/namespaced.ts': `
import * as craft from '@craft-ts/core';

export const namespaced = craft.state('namespaced', 0, function* () {
  const kept = yield* craft.craftMethod('kept', () => 1);
  yield* craft.craftMethod('secret', () => 2);
  return { kept };
});
`,
        'src/app/added.ts': `
import { craftMethod as method, state } from '@craft-ts/core';

export const added = state('added', 0, function* () {
  const kept = yield* method('kept', () => 1);
  yield* method('secret', () => 2);
  return { kept };
});
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([]);
    // One output per file, in path order: added, aliased, namespaced.
    expect(output).toBe(
      [
        `import { craftMethod as method, state, craftPrivate } from '@craft-ts/core';

export const added = state('added', 0, function* () {
  const kept = yield* method('kept', () => 1);
  yield* craftPrivate(method('secret', () => 2));
});
`,
        `import { craftMethod as method, craftPrivate as hide, state } from '@craft-ts/core';

export const aliased = state('aliased', 0, function* () {
  const kept = yield* method('kept', () => 1);
  if (debug) {
    yield* hide(method('secret', () => 2));
  }
  yield* hide(method('already', () => 3));
});
`,
        `import * as craft from '@craft-ts/core';

export const namespaced = craft.state('namespaced', 0, function* () {
  const kept = yield* craft.craftMethod('kept', () => 1);
  yield* craft.craftPrivate(craft.craftMethod('secret', () => 2));
});
`,
      ].join('\n'),
    );
  });

  it('resolves a callee through its binding at the call site, not its name', async () => {
    const { messages } = await lintFixture({
      'src/app/shadowed.ts': `
        import { state as makeState, craftPipe } from '@craft-ts/core';
        import { state } from 'other-lib';

        export function build(makeState: Function) {
          return makeState('x', 0, (row) => ({ id: row }));
        }
        export function local() {
          const craftPipe = (...args: unknown[]) => args;
          return craftPipe(context, () => ({}));
        }
        export const fromOtherLib = state('y', 0, () => ({}));
        export const real = makeState('z', 0, () => ({}));
      `,
    });

    expect(messages).toEqual([NOT_GENERATOR]);
  });

  it('checks the insertion of a named or unnamed craftStateMachine, and form insertions', async () => {
    const { messages } = await lintFixture({
      'src/app/machine.ts': `
        import { craftStateMachine, insertForm, insertByIdentifierQuery } from '@craft-ts/core';

        export const named = craftStateMachine('door', () => ({}), {}, () => ({}), () => ({}));
        export const unnamed = craftStateMachine(() => ({}), {}, () => ({}), function* () {});
        export const form = insertForm({ parallel: true }, () => ({}));
        export const byId = insertByIdentifierQuery(() => ({}));
      `,
    });

    expect(messages).toEqual([NOT_GENERATOR, NOT_GENERATOR, NOT_GENERATOR]);
  });

  it('accepts an arrow that returns the composition of craftPipe', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftPipe, craftPipe as compose, state } from '@craft-ts/core';
        import * as craft from '@craft-ts/core';

        export const a = state('a', 0, (c) => craftPipe(c, first, second));
        export const b = state('b', 0, (c) => compose(c, first, second));
        export const d = state('d', 0, (c) => craft.craftPipe(c, first, second));
        const named = (c) => craftPipe(c, first, second);
        export const e = state('e', 0, named);
      `,
    });

    expect(messages).toEqual([]);
  });

  it('still refuses any other arrow, including a lookalike craftPipe', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftPipe, state } from '@craft-ts/core';
        import { craftPipe as other } from 'some-lib';
        import { craftPipe as local } from './pipes';

        export const a = state('a', 0, (c) => ({ reset: () => 0 }));
        export const b = state('b', 0, (c) => other(c, first, second));
        export const d = state('d', 0, (c) => local(c, first, second));
        export const e = state('e', 0, async (c) => craftPipe(c, first, second));
        export const f = state('f', 0, (craftPipe) => craftPipe(c, first, second));
        export const g = state('g', 0, (c) => ({ pipe: craftPipe(c, first, second) }));
      `,
    });

    expect(messages).toEqual(Array(6).fill(NOT_GENERATOR));
  });
});

async function lintFixture(
  files: Record<string, string>,
  options: { fix?: boolean } = {},
): Promise<{ messages: string[]; output: string }> {
  const tempDirectory = await mkdtemp(
    join(tmpdir(), 'no-insertion-return-rule-'),
  );
  tempDirectories.push(tempDirectory);

  await writeFixtureFiles(tempDirectory, {
    'tsconfig.json': JSON.stringify(
      {
        compilerOptions: { module: 'preserve', strict: true, target: 'ES2022' },
        include: ['src/**/*.ts'],
      },
      null,
      2,
    ),
    ...files,
  });

  const linter = new RuleLinter({
    cwd: tempDirectory,
    fix: options.fix,
    plugins: {
      local: {
        rules: {
          'no-insertion-return': noInsertionReturnRule,
        },
      },
    },
    rules: {
      'local/no-insertion-return': 'error',
    },
  });

  const results = linter.lintFiles(['src/**/*.ts']);

  return {
    messages: results.flatMap((result) =>
      result.messages.map((message) => message.message),
    ),
    output: results.map((result) => result.output ?? '').join('\n'),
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
