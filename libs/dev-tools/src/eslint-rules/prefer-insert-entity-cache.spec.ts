import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import tsParser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const plugin = createRequire(import.meta.url)('./index.cjs');
const rule = 'craft-ts/prefer-insert-entity-cache';
const here = dirname(fileURLToPath(import.meta.url));

/**
 * Lints `body` as the file `name`, typed from a program held in memory: the
 * file is never written, and the only types it needs are its own.
 */
function lint(body: string, name = 'src/feature.ts') {
  const filename = join(here, '__in-memory__', name);
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (file, ...rest) =>
    file === filename
      ? ts.createSourceFile(file, body, options.target!, true)
      : getSourceFile.call(host, file, ...rest);
  host.fileExists = (file) => file === filename || fileExists.call(host, file);
  host.readFile = (file) =>
    file === filename ? body : readFile.call(host, file);
  const program = ts.createProgram([filename], options, host);
  return new Linter({ cwd: here }).verify(
    body,
    {
      files: ['**/*.ts'],
      languageOptions: {
        parser: tsParser,
        parserOptions: { programs: [program] },
      },
      plugins: { 'craft-ts': plugin },
      rules: { [rule]: 'error' },
    },
    { filename },
  );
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
  ])('reports %s', (_name, queries) => {
    const messages = run(queries);
    expect(messages.map((message) => message.ruleId)).toEqual([rule]);
    expect(messages[0].message).toContain(
      'if another query reads the same entity, share it with `insertEntityCache`',
    );
    // The line a directive is written above: the call, not the loader.
    expect(messages[0].line).toBe(header.split('\n').length + 1);
  });

  it('follows an aliased import', () => {
    const messages = lint(`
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
  ])('leaves %s alone', (_name, queries) => {
    expect(run(queries)).toEqual([]);
  });

  it('leaves a query that is not the core one alone', () => {
    expect(
      lint(`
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
  ])('does not look at %s', (_name, file) => {
    expect(
      run(
        `query('users', { params: () => true, loader: async (): Promise<User[]> => [] });`,
        file,
      ),
    ).toEqual([]);
  });

  it('is silenced by a directive that says why', () => {
    const messages = lint(`${header}
      // eslint-disable-next-line craft-ts/prefer-insert-entity-cache -- a search: no page reads one of its results
      query('search', { params: () => 'a', loader: async (): Promise<User[]> => [] });
    `);
    expect(messages).toEqual([]);
  });
});

describe('disabling prefer-insert-entity-cache needs a reason', () => {
  const lintDirectives = (body: string) =>
    new Linter()
      .verify(
        body,
        {
          files: ['**/*.ts'],
          // Only this rule's reports: the directives silence nothing here,
          // which ESLint reports on its own.
          linterOptions: { reportUnusedDisableDirectives: 0 },
          languageOptions: { parser: tsParser },
          plugins: { 'craft-ts': plugin },
          rules: { 'craft-ts/no-forbidden-eslint-disable': 'error' },
        },
        { filename: 'component.ts' },
      )
      .filter(
        ({ ruleId }) => ruleId === 'craft-ts/no-forbidden-eslint-disable',
      );

  it('reports a directive without "-- why", and accepts one with it', () => {
    const messages = lintDirectives(
      [
        '// eslint-disable-next-line craft-ts/prefer-insert-entity-cache',
        'const a = 1;',
        '// eslint-disable-next-line craft-ts/prefer-insert-entity-cache -- no page reads these',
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
