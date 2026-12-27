import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./require-craft-resource-trigger-yield.cjs');
const tempDirectories: string[] = [];

describe('require-craft-resource-trigger-yield', () => {
  afterEach(async () => {
    await Promise.all(
      tempDirectories
        .splice(0)
        .map((directory) => rm(directory, { force: true, recursive: true })),
    );
  });

  it('requires yield* for triggers in generator functions', async () => {
    const { messages } = await lintFixture(`
      import { asyncProcess, craftGen, craftUse, mutation, query } from '@craft-ts/core';

      const users = craftUse(query('users', { method: (value) => value, loader: () => Promise.resolve([]) }));
      const save = craftUse(mutation('save', { method: (value) => value, loader: () => Promise.resolve(undefined) }));
      const validate = craftUse(asyncProcess('validate', { method: (value) => value, loader: () => Promise.resolve(undefined) }));

      const program = craftGen(function* (value) {
        users.call(value);
        save.mutate(value);
        validate.method(value);
      });
    `);

    expect(messages).toEqual([
      'query.call(...) must be consumed with `yield*` inside a generator function.',
      'mutation.mutate(...) must be consumed with `yield*` inside a generator function.',
      'asyncProcess.method(...) must be consumed with `yield*` inside a generator function.',
    ]);
  });

  it('accepts yield* and ordinary UI callbacks', async () => {
    const { messages } = await lintFixture(`
      import { craftUse, mutation, query } from '@craft-ts/core';

      const users = craftUse(query('users', { method: (value) => value, loader: () => Promise.resolve([]) }));
      const save = craftUse(mutation('save', { method: (value) => value, loader: () => Promise.resolve(undefined) }));

      function* generator() {
        yield* users.call('a');
        yield* save.mutate('b');
      }

      const click = () => save.mutate('from-ui');
      void generator;
      void click;
    `);

    expect(messages).toEqual([]);
  });

  it('requires yield* for reload() of a resource it can prove', async () => {
    const { messages } = await lintFixture(`
      import { craftUse, query } from '@craft-ts/core';

      const users = craftUse(query('users', { loader: () => Promise.resolve([]) }));
      users.reload();
      const click = () => { users.refresh(); };

      query('time', { loader: () => Promise.resolve(1) }, function* ({ resource }) {
        yield* craftMethod('now', function* () {
          resource.reload();
        });
      });
    `);

    expect(messages).toEqual(
      ['users.reload', 'users.refresh', 'resource.reload'].map((call) => {
        const method = call.split('.')[1];
        return `${method}() does nothing until it is consumed: write \`yield* ${call}()\` inside a generator function.`;
      }),
    );
  });

  it('leaves consumed, returned and unrelated reloads alone', async () => {
    const { messages } = await lintFixture(`
      import { craftUse, query } from '@craft-ts/core';

      const users = craftUse(query('users', { loader: () => Promise.resolve([]) }));
      function* again() {
        yield* users.reload();
        return users.reload();
      }
      const later = () => users.reload();
      craftUse(users.refresh());

      location.reload();
      window.location.reload();
      async function e2e(page) { await page.reload(); }
      const retry = (recovery) => { recovery.reload(); };
      query('time', { loader: () => Promise.resolve(1) }, ({ reload }) => {
        const context = { reload };
        context.reload();
        return {};
      });
    `);

    expect(messages).toEqual([]);
  });

  // The service type brands every `reload` of an output as a lazy action, but
  // a browser boundary runs it at once.
  it('leaves the reload() of a browser boundary alone, whatever its type says', async () => {
    const { messages } = await lintFixture(
      `
      import type { Location } from './browser-boundaries';
      type Yieldable<Shape> = { [Key in keyof Shape]: Shape[Key] & { readonly RAW_REACTIVE_ACTION: Shape[Key] } };
      declare const location: Yieldable<Location>;
      location.reload();
    `,
      {
        typed: true,
        files: {
          'browser-boundaries.ts':
            'export type Location = { reload: () => void };',
        },
      },
    );

    expect(messages).toEqual([]);
  });

  it('reads the types of a receiver declared elsewhere', async () => {
    const { messages } = await lintFixture(
      `
      declare const RAW_REACTIVE_ACTION: unique symbol;
      type Action = (() => Generator<never, boolean, unknown>) & {
        readonly [RAW_REACTIVE_ACTION]: () => boolean;
      };
      declare const Users: { list: { reload: Action } };
      declare const recovery: { reload(): void };
      declare const context: { reload(): Generator<string, boolean, unknown> };

      export function run() {
        Users.list.reload();
        recovery.reload();
        context.reload();
      }
    `,
      { typed: true },
    );

    expect(messages).toEqual([
      'reload() does nothing until it is consumed: write `yield* Users.list.reload()` inside a generator function.',
    ]);
  });
});

async function lintFixture(
  source: string,
  {
    typed = false,
    files = {},
  }: { typed?: boolean; files?: Record<string, string> } = {},
): Promise<{ messages: string[] }> {
  const directory = await mkdtemp(
    join(tmpdir(), 'require-craft-resource-trigger-yield-rule-'),
  );
  tempDirectories.push(directory);
  await writeFile(join(directory, 'fixture.ts'), source);
  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(directory, name), content);
  }
  if (typed) {
    await writeFile(
      join(directory, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { strict: true },
        include: ['*.ts'],
      }),
    );
  }

  const linter = new RuleLinter({
    cwd: directory,
    plugins: { local: { rules: { trigger: rule } } },
    rules: { 'local/trigger': 'error' },
  });

  const results = linter.lintFiles(['fixture.ts']);
  return {
    messages: results.flatMap((result) =>
      result.messages.map((message) => message.message),
    ),
  };
}
