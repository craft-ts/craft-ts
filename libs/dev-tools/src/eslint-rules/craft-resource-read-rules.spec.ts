import { createRequire } from 'node:module';
import tsParser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const fallback = 'craft-ts/no-yield-star-nullish-fallback';
const settled = 'craft-ts/prefer-settled-resource-read';
const lint = (body: string) =>
  new Linter().verify(
    body,
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser },
      plugins: { 'craft-ts': plugin },
      rules: { [fallback]: 'error', [settled]: 'warn' },
    },
    { filename: 'feature.ts' },
  );

const fixture = (read: string) => `
  import { craftComputed, query as readQuery, state } from '@craft-ts/core';
  import * as effect from '@craft-ts/effect';
  function* factory() {
    const todos = yield* readQuery('todos', { params: () => true, loader: async () => [] });
    const draft = yield* state('draft', '');
    yield* effect.queryEffect('status', {}, function* (context) {
      yield* craftComputed('remaining', function* () {
        const list = ${read};
        return list.length;
      });
    });
  }
`;

describe('Craft resource fallbacks', () => {
  it.each(['todos.value()', 'context.resource.value()', 'draft()'])(
    'rejects a fallback on the reader %s',
    (read) => {
      expect(lint(fixture(`yield* ${read} ?? []`))).toEqual([
        expect.objectContaining({
          ruleId: fallback,
          severity: 2,
          message: expect.stringContaining(`(yield* ${read}) ?? fallback`),
        }),
      ]);
    },
  );

  it.each(['todos.value()', 'context.resource.value()'])(
    'recommends settled for a derived collection fallback on %s',
    (read) => {
      expect(lint(fixture(`(yield* ${read}) ?? []`))).toEqual([
        expect.objectContaining({
          ruleId: settled,
          severity: 1,
          message: expect.stringContaining('asyncStateNode'),
        }),
      ]);
    },
  );

  it('handles an inline destructured resource insertion without treating method parameters as resources', () => {
    expect(
      lint(`
      import { query } from '@craft-ts/core';
      function* factory() {
        yield* query('todos', {}, function* ({ resource: r }) {
          return yield* r.value() ?? [];
        });
        yield* query('other', { method: function* ({ resource: r }) {
          return yield* r.value() ?? [];
        }});
      }
    `).map(({ ruleId }) => ruleId),
    ).toEqual([fallback]);
  });

  it('ignores a shadowed primitive constructor and a generator fallback', () => {
    expect(
      lint(`
      import { query } from '@craft-ts/core';
      function* factory(query, maybeGenerator) {
        const local = yield* query('local', {});
        yield* local.value() ?? [];
        yield* maybeGenerator() ?? (function* () { return []; })();
      }
    `),
    ).toEqual([]);
  });

  it('allows defaults on state and status-aware derived views', () => {
    expect(lint(fixture('(yield* draft()) ?? []'))).toEqual([]);
    expect(
      lint(
        fixture('(yield* todos.value()) ?? []').replace(
          'const list =',
          'if (yield* todos.isLoading()) return 0; const list =',
        ),
      ),
    ).toEqual([]);
    expect(
      lint(
        fixture('(yield* todos.value()) ?? []').replace(
          'const list = (yield* todos.value()) ?? [];\n        return list.length;',
          'return (yield* todos.value()) ?? [];',
        ),
      ),
    ).toEqual([]);
  });
});
