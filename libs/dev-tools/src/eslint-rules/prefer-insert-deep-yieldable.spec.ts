import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./prefer-insert-deep-yieldable.cjs');

const MESSAGE =
  'Prefer `insertDeepYieldable()` on the primitive that creates `spaceQuery`, then read `spaceQuery.items` directly instead of calling `deepYieldable(...)` here.';

describe('prefer-insert-deep-yieldable', () => {
  it('reports deepYieldable around a primitive output property', async () => {
    const messages = await lint(`
      import { deepYieldable, query } from '@craft-ts/core';

      function* test() {
        const spaceQueryGenerator = query('spaceItems', {
          loader: function* () { return { items: [] }; },
        });
        const spaceQuery = yield* spaceQueryGenerator;
        const deepItems = deepYieldable(spaceQuery.items);
        yield deepItems;
      }
    `);

    expect(messages).toEqual([MESSAGE]);
  });

  it('supports a direct primitive yield and aliased deepYieldable', async () => {
    const messages = await lint(`
      import { deepYieldable as deep, state } from '@craft-ts/core';

      function* test() {
        const catalog = yield* state('catalog', { products: [] });
        deep(catalog.products);
      }
    `);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('catalog.products');
  });

  it('reports a property the primitive owns even when another one is a craftComputed', async () => {
    const messages = await lint(`
      import { craftComputed, deepYieldable, state } from '@craft-ts/core';

      function* test() {
        const catalog = yield* state('catalog', { products: [] }, function* () {
          yield* craftComputed('count', function* () { return 1; });
        });
        deepYieldable(catalog.products);
      }
    `);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('catalog.products');
  });

  it('does not ask for an insertion a craftComputed cannot take', async () => {
    // `craftComputed` has no insertion pipe and no deep option: reading it
    // through `deepYieldable(...)` is the only form there is.
    const messages = await lint(`
      import { craftComputed, deepYieldable, state } from '@craft-ts/core';

      function* test() {
        const catalog = yield* state('catalog', { products: [] }, function* () {
          yield* craftComputed('visible', function* () { return [{ id: 1 }]; });
        });
        const visible = deepYieldable(catalog.visible);
        yield visible;
      }
    `);

    expect(messages).toEqual([]);
  });

  it('follows an aliased craftComputed and a primitive held in a generator variable', async () => {
    const messages = await lint(`
      import { craftComputed as computed, deepYieldable, query } from '@craft-ts/core';

      function* test() {
        const generator = query('items', {
          loader: function* () { return []; },
        }, function* () {
          yield* computed('visible', () => []);
        });
        const items = yield* generator;
        deepYieldable(items.visible);
      }
    `);

    expect(messages).toEqual([]);
  });

  it('does not track a value that is itself a craftComputed', async () => {
    const messages = await lint(`
      import { craftComputed, deepYieldable } from '@craft-ts/core';

      function* test() {
        const rows = yield* craftComputed('rows', () => ({ items: [] }));
        deepYieldable(rows.items);
      }
    `);

    expect(messages).toEqual([]);
  });

  it('keeps explicit adaptation of unrelated values valid', async () => {
    const messages = await lint(`
      import { deepYieldable, craftComputed } from '@craft-ts/core';

      const user = deepYieldable(input);
      const selected = deepYieldable(craftComputed('selected', () => input));
      const unrelated = deepYieldable(value.items);
    `);

    expect(messages).toEqual([]);
  });
});

async function lint(source: string): Promise<string[]> {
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
