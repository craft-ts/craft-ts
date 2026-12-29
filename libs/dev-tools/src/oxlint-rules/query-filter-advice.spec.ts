import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rules = {
  params: require('./prefer-query-params-for-filter-state.cjs'),
  method: require('./prefer-query-method-over-state-trigger.cjs'),
};

// The two rules used to give diverging advice on the same state. Exactly one of
// them speaks for it.
describe('advice on a state feeding resource params', () => {
  it('gives a state that only feeds a query both choices, once', () => {
    const messages = lint(`
      import { query, state } from '@craft-ts/core';

      function* body() {
        const search = yield* state('search', '');
        yield* query('users', { params: () => search(), loader: loadUsers });
      }
    `);

    expect(messages).toEqual([
      [
        'local/method',
        "'search' is only used to feed 'params' into query(...); it is never read for anything else. Use queryParams(...) if the value must survive a reload or be shared by URL; otherwise drop the state() and trigger query directly with its own `method` option.",
      ],
    ]);
  });

  it('gives a state that is also read elsewhere both choices, once', () => {
    const messages = lint(`
      import { craftComputed, query, state } from '@craft-ts/core';

      function* body() {
        const search = yield* state('search', '');
        const label = craftComputed('label', () => search());
        yield* query('users', { params: search, loader: loadUsers });
      }
    `);

    expect(messages).toEqual([
      [
        'local/params',
        "Resource params for query(...) depend on state 'search'. Use queryParams(...) if the value must survive a reload or be shared by URL; otherwise trigger query with its own `method` option instead of a state().",
      ],
    ]);
  });

  it('keeps the other states of the same params', () => {
    const messages = lint(`
      import { craftComputed, query, state } from '@craft-ts/core';

      const search = state('search', '');
      const page = state('page', 1);
      query('search', { params: search, loader: loadUsers });
      query('users', {
        params: () => ({ search: search(), page: page() }),
        loader: loadUsers,
      });
    `);

    // `search` is read inside the second params, so it is not the method shape.
    expect(messages.map(([rule]) => rule)).toEqual([
      'local/params',
      'local/params',
    ]);
  });

  it('does not offer the URL to a mutation', () => {
    const messages = lint(`
      import { mutation, state } from '@craft-ts/core';

      const draft = state('draft', '');
      mutation('save', { params: draft, loader: saveDraft });
    `);

    expect(messages).toEqual([
      [
        'local/method',
        "'draft' is only used to feed 'params' into mutation(...); it is never read for anything else. Drop the state() and trigger mutation directly with its own `method` option instead.",
      ],
    ]);
  });

  it('does not offer the URL to an asyncProcess that saves', () => {
    const messages = lint(`
      import { asyncProcess, state } from '@craft-ts/core';

      const open = state('open', false);
      asyncProcess('save', {
        params: open,
        loader: async ({ params }) => localStorage.setItem('panel', params),
      });
    `);

    expect(messages).toHaveLength(1);
    expect(messages[0]?.[1]).not.toContain('queryParams');
  });
});

function lint(source: string): [string, string][] {
  const linter = new RuleLinter({
    plugins: { local: { rules } },
    rules: { 'local/params': 'warn', 'local/method': 'error' },
  });

  const [result] = linter.lintText(source, 'fixture.ts');
  return result.messages.map((message) => [
    message.ruleId ?? '',
    message.message,
  ]);
}
