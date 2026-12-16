import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rule = require('./no-component-primitive-read.cjs');
const plugin = require('./index.cjs');
const IMPORTS = `
  import { craftComponent, p } from '@craft-ts/component';
  import {
    craftPrivate,
    craftUse,
    query,
    settled,
    state,
    withProviders,
  } from '@craft-ts/core';
`;

describe('no-component-primitive-read', () => {
  it.each([
    ['a member of a query', 'const status = yield* users.status();'],
    ['a state', 'const value = yield* count();'],
    ['a member of a state', 'const value = yield* count.double();'],
    ['a settled source', 'const value = yield* settled(users);'],
    ['a craftUse read', 'const value = craftUse(users.status());'],
    ['a read in the returned expression', 'return p(yield* users.value());'],
  ])('reports %s read in the factory', async (_case, statement) => {
    const messages = await lintText(`${IMPORTS}
      craftComponent('Users', function* () {
        const users = yield* query('users', { params: () => true, loader });
        const count = yield* state('count', 0);
        ${statement}
      });
    `);

    expect(messages).toEqual([
      expect.stringContaining('the craftComponent factory that declares it'),
    ]);
  });

  it.each([
    ['@craft-ts/effect', 'queryEffect'],
    ['@craft-ts/effect', 'mutationEffect'],
    ['@craft-ts/effect', 'asyncProcessEffect'],
    ['@craft-ts/stream', 'streamSignal'],
  ])('covers the primitives of %s: %s', async (module, primitive) => {
    const messages = await lintText(`${IMPORTS}
      import { ${primitive} } from '${module}';
      craftComponent('Users', function* () {
        const users = yield* ${primitive}('users', config);
        const status = yield* users.status();
        return p(status);
      });
    `);

    expect(messages).toEqual([expect.stringContaining("'users'")]);
  });

  it('sees a declaration through pipe and craftPrivate', async () => {
    const messages = await lintText(`${IMPORTS}
      craftComponent('Users', function* () {
        const users = yield* query('users', { loader }).pipe(
          withProviders(() => []),
        );
        const count = yield* craftPrivate(state('count', 0));
        yield* users.status();
        yield* count();
      });
    `);

    expect(messages).toEqual([
      expect.stringContaining("'users'"),
      expect.stringContaining("'count'"),
    ]);
  });

  it('allows declaring primitives and reading them where they are used', async () => {
    const messages = await lintText(`${IMPORTS}
      craftComponent('Users', function* () {
        const page = yield* state('page', 1);
        const users = yield* query('users', { params: page, loader });
        const selector = users.select();
        return div([
          p(users.status),
          p(function* () { return yield* users.value(); }),
          button({ click: function* () { yield* page.next(); } }, 'Next'),
        ]);
      });
    `);

    expect(messages).toEqual([]);
  });

  it('leaves reads of what the factory did not declare to other rules', async () => {
    const messages = await lintText(`${IMPORTS}
      const users = yield* query('users', { loader });
      craftComponent('Users', function* () {
        const { count } = yield* Service();
        yield* users.status();
        yield* count();
      });
    `);

    expect(messages).toEqual([]);
  });

  it('is enabled in the presets', () => {
    expect(plugin.rules['no-component-primitive-read']).toBe(rule);
    for (const preset of ['recommended', 'effect']) {
      expect(
        plugin.configs[preset].rules['craft-ts/no-component-primitive-read'],
      ).toBe('error');
    }
  });
});

async function lintText(source: string): Promise<string[]> {
  const eslint = new ESLint({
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

  const [result] = await eslint.lintText(source, { filePath: 'fixture.ts' });
  return result.messages.map((message) => message.message);
}
