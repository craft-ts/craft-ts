import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const plugin = createRequire(import.meta.url)('./index.cjs');
const rule = 'craft-ts/prefer-insert-entity-cache';

/** Where the linted files live: typed, and only from their own declarations. */
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'craft-entity-cache-'));
  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        noEmit: true,
        types: [],
      },
      include: ['src'],
    }),
  );
});

afterAll(() => rm(directory, { recursive: true, force: true }));

/** Lints `body` as the file `name`. */
async function lint(body: string, name = 'src/feature.ts') {
  const file = join(directory, name);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
  return new RuleLinter({
    cwd: directory,
    plugins: { 'craft-ts': plugin },
    rules: { [rule]: 'error' },
  }).lintText(body, name)[0].messages;
}

const header = `
  import { query, insertEntityCache, insertQueryPipe, insertReloadInterval } from '@craft-ts/core';
  type User = { readonly id: number; readonly name: string };
  type Order = { readonly id: string; readonly total: number };
  type Tag = { readonly label: string };
  type __Row = { readonly id: number };
  declare const Cache: unknown;
`;

const run = (queries: string, name?: string) =>
  lint(`${header}\n${queries}`, name);

describe('prefer-insert-entity-cache', () => {
  it('is an error in recommended and plainFrontend', () => {
    expect(plugin.configs.recommended.rules[rule]).toBe('error');
    expect(plugin.configs.plainFrontend.rules[rule]).toBe('error');
  });

  it.each([
    [
      'an async loader of a list',
      `query('users', { params: () => true, loader: async (): Promise<User[]> => [] });`,
    ],
    [
      'a generator loader of a readonly list',
      `query('users', { params: () => true, loader: function* (): Generator<never, readonly User[], unknown> { return []; } });`,
    ],
    [
      'a list that may be an exception instead',
      `query('users', { params: () => true, loader: async (): Promise<User[] | { readonly _tag: 'DOWN' }> => [] });`,
    ],
    [
      'entities with a string id',
      `query('orders', { params: () => true, loader: async (): Promise<Order[]> => [] });`,
    ],
    [
      'entities of a type whose name starts with two underscores',
      `query('rows', { params: () => true, loader: async (): Promise<__Row[]> => [] });`,
    ],
    [
      'a loader written as a method',
      `query('users', { params: () => true, async loader(): Promise<User[]> { return []; } });`,
    ],
    [
      'a list with an identifier, a page of a pagination',
      `query('page', { params: () => 1, identifier: (page: number) => String(page), loader: async (): Promise<User[]> => [] });`,
    ],
    [
      'an insertion that is not the entity cache',
      `query('users', { params: () => true, loader: async (): Promise<User[]> => [] }, insertReloadInterval(1000));`,
    ],
    [
      'a typed list of a narrower shape',
      `query('users', { params: () => true, loader: async () => [{ id: 1, name: 'a' }] });`,
    ],
  ])('reports %s', async (_name, queries) => {
    const messages = await run(queries);
    expect(messages.map((message) => message.ruleId)).toEqual([rule]);
    expect(messages[0].message).toContain(
      'if another query reads the same entity, share it with `insertEntityCache`',
    );
    // The line a directive is written above: the call, not the loader.
    expect(messages[0].line).toBe(header.split('\n').length + 1);
  });

  it('follows an aliased import', async () => {
    const messages = await lint(`
      import { query as load } from '@craft-ts/core';
      type User = { readonly id: number };
      load('users', { params: () => true, loader: async (): Promise<User[]> => [] });
    `);
    expect(messages).toHaveLength(1);
  });

  it.each([
    [
      'the entity cache as the only insertion',
      `query('users', { params: () => true, loader: async (): Promise<User[]> => [] }, insertEntityCache(Cache, { entities: (users) => users }));`,
    ],
    [
      'the entity cache inside a pipe',
      `query('users', { params: () => true, loader: async (): Promise<User[]> => [] }, insertQueryPipe(insertReloadInterval(1000), insertEntityCache(Cache, { entities: (users) => users })));`,
    ],
    [
      'an insertion held in a variable: it cannot be read from here',
      `declare const insertion: ReturnType<typeof insertReloadInterval>;
       query('users', { params: () => true, loader: async (): Promise<User[]> => [] }, insertion);`,
    ],
    [
      'a single entity',
      `query('user', { params: () => 1, loader: async (): Promise<User> => ({ id: 1, name: 'a' }) });`,
    ],
    [
      'a list of objects with no id',
      `query('tags', { params: () => true, loader: async (): Promise<Tag[]> => [] });`,
    ],
    [
      'a list of primitives',
      `query('names', { params: () => true, loader: async (): Promise<string[]> => [] });`,
    ],
    [
      'objects whose id is not a string or a number',
      `query('flags', { params: () => true, loader: async (): Promise<{ readonly id: boolean }[]> => [] });`,
    ],
    [
      'an object that holds a list',
      `query('page', { params: () => true, loader: async (): Promise<{ readonly items: User[] }> => ({ items: [] }) });`,
    ],
    [
      'a loader whose type is not known',
      `declare const anything: any;
       query('users', { params: () => true, loader: anything });`,
    ],
    [
      'a query with no loader',
      `query('users', { params: () => true, stream: anything });
       declare const anything: any;`,
    ],
  ])('leaves %s alone', async (_name, queries) => {
    expect(await run(queries)).toEqual([]);
  });

  it('leaves a query that is not the core one alone', async () => {
    expect(
      await lint(`
        import { query } from './my-own-query';
        type User = { readonly id: number };
        query('users', { params: () => true, loader: async (): Promise<User[]> => [] });
      `),
    ).toEqual([]);
  });

  it.each([
    ['a spec', 'src/users.spec.ts'],
    ['a type spec', 'src/users.types.spec.ts'],
    ['a test', 'src/users.test.ts'],
    ['a documentation snippet', 'apps/docs/tests/snippets/guide/users.ts'],
    ['an end-to-end file', 'e2e/users.ts'],
  ])('does not look at %s', async (_name, file) => {
    expect(
      await run(
        `query('users', { params: () => true, loader: async (): Promise<User[]> => [] });`,
        file,
      ),
    ).toEqual([]);
  });
});

describe('disabling prefer-insert-entity-cache needs a reason', () => {
  const lintDirectives = (body: string) =>
    new RuleLinter({
      plugins: { 'craft-ts': plugin },
      rules: { 'craft-ts/no-forbidden-oxlint-disable': 'error' },
    }).lintText(body, 'component.ts')[0].messages;

  it('reports a directive without "-- why", and accepts one with it', () => {
    const messages = lintDirectives(
      [
        '// oxlint-disable-next-line craft-ts/prefer-insert-entity-cache',
        'const a = 1;',
        '// oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- no page reads these',
        'const b = 2;',
      ].join('\n'),
    );
    expect(messages.map((message) => message.messageId)).toEqual([
      'missingReason',
    ]);
    expect(messages[0].line).toBe(1);
    expect(messages[0].message).toContain(
      "'craft-ts/prefer-insert-entity-cache' needs a reason",
    );
  });
});
