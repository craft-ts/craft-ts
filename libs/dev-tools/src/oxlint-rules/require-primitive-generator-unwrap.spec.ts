import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const requireUnwrapRule = require('./require-primitive-generator-unwrap.cjs');

const tempDirectories: string[] = [];

describe('require-primitive-generator-unwrap', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('reports a bare primitive call inside a craftService generator factory', async () => {
    const { messages } = await lintFixture({
      'src/app/auth.ts': `
        import { craftService, mutation } from '@craft-ts/core';

        export const auth = craftService({ name: 'Auth', providedIn: 'global' }, function* () {
          const register = mutation({
            method: (p) => p,
            loader: () => Promise.resolve(p),
          });
          return { register };
        });
      `,
    });

    expect(messages).toEqual([
      "'mutation(...)' returns a primitive generator that must be consumed: use `yield* mutation(...)` inside a generator factory.",
    ]);
  });

  it('reports a bare primitive call in a component field', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { state } from '@craft-ts/core';

        export class CounterComponent {
          readonly counter = state(0);
        }
      `,
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("'state(...)'");
  });

  it('does not report a consumed primitive (yield* or craftUse)', async () => {
    const { messages } = await lintFixture({
      'src/app/ok.ts': `
        import { craftService, craftUse, query, state } from '@craft-ts/core';

        export const users = craftService({ name: 'Users', providedIn: 'global' }, function* () {
          const list = yield* query({ params: () => true, loader: () => Promise.resolve([]) });
          return { list };
        });

        export class C {
          readonly s = craftUse(state(0));
        }
      `,
    });

    expect(messages).toEqual([]);
  });

  it('does not report a direct factory return or a queryParams concise body', async () => {
    const { messages } = await lintFixture({
      'src/app/routes.ts': `
        import { craftService, query, queryParams } from '@craft-ts/core';

        export const slow = craftService({ name: 'Slow', providedIn: 'global' }, () =>
          query({ params: () => true, loader: () => Promise.resolve(1) }),
        );

        export const routes = [
          {
            path: 'list',
            queryParams: () => queryParams({ state: {} }),
          },
        ];
      `,
    });

    expect(messages).toEqual([]);
  });

  it('does not report lazy queryParams definitions in route lists or module declarations', async () => {
    const { messages } = await lintFixture({
      'src/app/routes.ts': `
        import { craftRoute, craftRoutes, queryParams } from '@craft-ts/core';

        export const shared = queryParams('shared', { state: {} });
        export const routes = craftRoutes('demo', [
          craftRoute('list', {
            queryParams: [queryParams('list', { state: {} })],
          }),
        ]);
      `,
    });

    expect(messages).toEqual([]);
  });

  it('does not report a direct primitive return from a craftService factory', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftService, state } from '@craft-ts/core';

        export const { CounterView } = craftService(
          { name: 'counterView', providedIn: 'toProvide' },
          () => state('counter', 0),
        ) as { CounterView: () => unknown };
      `,
    });

    expect(messages).toEqual([]);
  });

  it('still reports a bare primitive inside a craftComponent generator template', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftComponent } from '@craft-ts/component';
        import { state } from '@craft-ts/core';

        export const Counter = craftComponent(
          'Counter',
          function* () {
            const counter = state('counter', 0);
            return counter();
          },
        );
      `,
    });

    expect(messages).toEqual([
      "'state(...)' returns a primitive generator that must be consumed: use `yield* state(...)` inside a generator factory.",
    ]);
  });

  it('does not treat the craftComponent template as a primitive factory', async () => {
    const { messages } = await lintFixture({
      'src/app/counter.ts': `
        import { craftComponent } from '@craft-ts/component';
        import { state } from '@craft-ts/core';

        export const Counter = craftComponent(
          'Counter',
          () => state('counter', 0),
        );
      `,
    });

    expect(messages).toEqual([
      "'state(...)' returns a primitive generator that must be consumed: use `yield* state(...)` inside a generator factory.",
    ]);
  });

  it('does not report destructured readers or non-imported identifiers', async () => {
    const { messages } = await lintFixture({
      'src/app/reader.ts': `
        import { state as craftState } from '@craft-ts/core';

        export const selectors = ({ patch, state }) => state().page;

        const state = (value) => value;
        export const local = state(1);
      `,
    });

    expect(messages).toEqual([]);
  });

  it('autofixes with yield* inside a generator factory', async () => {
    const { output } = await lintFixture(
      {
        'src/app/auth.ts': `
        import { craftService, mutation } from '@craft-ts/core';

        export const auth = craftService({ name: 'Auth', providedIn: 'global' }, function* () {
          const register = mutation({
            method: (p) => p,
            loader: () => Promise.resolve(p),
          });
          return { ...mutation({ method: (p) => p, loader: () => Promise.resolve(p) }), register };
        });
      `,
      },
      { fix: true },
    );

    expect(output).toContain('const register = yield* mutation({');
    expect(output).toContain('...(yield* mutation({');
  });

  it.each([
    'src/app/counter.spec.ts',
    'src/app/counter.test.ts',
    'src/__tests__/counter.ts',
  ])('autofixes with craftUse in the test file %s', async (file) => {
    const { output } = await lintFixture(
      {
        [file]: `
        import { state } from '@craft-ts/core';

        export class CounterComponent {
          readonly counter = state(0);
        }
      `,
      },
      { fix: true },
    );

    expect(output).toContain('readonly counter = craftUse(state(0));');
    expect(output).toContain(
      "import { state, craftUse } from '@craft-ts/core';",
    );
  });

  it('neither writes nor advises craftUse where no-craft-use refuses it', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/counter.ts': `
        import { state } from '@craft-ts/core';

        export class CounterComponent {
          readonly counter = state(0);
        }
      `,
      },
      { fix: true },
    );

    expect(messages).toEqual([
      "'state(...)' returns a primitive generator that must be consumed: use `yield* state(...)` inside a generator factory.",
    ]);
    expect(output).not.toContain('craftUse');
  });

  it('reports craftComputed, craftMethod and craftEffect, now primitive generators', async () => {
    const { messages, output } = await lintFixture(
      {
        'src/app/todo.ts': `
import { craftComputed, craftEffect, craftMethod, craftService } from '@craft-ts/core';

export const todo = craftService({ name: 'Todo', providedIn: 'global' }, function* () {
  craftComputed('count', () => 1);
  craftMethod('reset', function* () {});
  craftEffect('log', () => undefined);
});

export class Page {
  readonly total = craftComputed('total', this, () => 1);
}
`,
      },
      { fix: true },
    );

    expect(messages).toEqual([
      "'craftComputed(...)' returns a primitive generator that must be consumed: use `yield* craftComputed(...)` inside a generator factory.",
    ]);
    expect(output)
      .toBe(`import { craftComputed, craftEffect, craftMethod, craftService } from '@craft-ts/core';

export const todo = craftService({ name: 'Todo', providedIn: 'global' }, function* () {
  yield* craftComputed('count', () => 1);
  yield* craftMethod('reset', function* () {});
  yield* craftEffect('log', () => undefined);
});

export class Page {
  readonly total = craftComputed('total', this, () => 1);
}
`);
  });

  it('treats craftPrivate(...) as consuming the primitive it wraps', async () => {
    const { messages } = await lintFixture({
      'src/app/todo.ts': `
        import { craftPrivate, craftService, state } from '@craft-ts/core';

        export const todo = craftService({ name: 'Todo', providedIn: 'global' }, function* () {
          yield* craftPrivate(state('draft', ''));
        });
      `,
    });

    expect(messages).toEqual([]);
  });

  it('ignores the low-level craftComputed of host/craft-signal', async () => {
    const { messages } = await lintFixture({
      'src/app/signal.ts': `
        import { craftComputed } from './host/craft-signal';

        export const doubled = craftComputed(() => 2);
      `,
    });

    expect(messages).toEqual([]);
  });
});

async function lintFixture(
  files: Record<string, string>,
  options: { fix?: boolean } = {},
): Promise<{ messages: string[]; output: string }> {
  const tempDirectory = await mkdtemp(
    join(tmpdir(), 'require-primitive-generator-unwrap-rule-'),
  );
  tempDirectories.push(tempDirectory);

  await writeFixtureFiles(tempDirectory, {
    'tsconfig.json': JSON.stringify(
      {
        compilerOptions: {
          module: 'preserve',
          strict: true,
          target: 'ES2022',
        },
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
          'require-primitive-generator-unwrap': requireUnwrapRule,
        },
      },
    },
    rules: {
      'local/require-primitive-generator-unwrap': 'error',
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
