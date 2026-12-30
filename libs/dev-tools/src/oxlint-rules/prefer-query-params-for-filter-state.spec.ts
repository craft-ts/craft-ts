import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./prefer-query-params-for-filter-state.cjs');

describe('prefer-query-params-for-filter-state', () => {
  it('reports state directly used as query params', async () => {
    const messages = await lint(`
      import { state } from '@craft-ts/core';
      import { query } from '@craft-ts/core';

      const selectedFilter = state('selectedFilter', 'all');
      // Read elsewhere: a state that only feeds params belongs to
      // prefer-query-method-over-state-trigger.
      selectedFilter();
      query('users', { params: selectedFilter, loader: loadUsers });
    `);

    expect(messages).toEqual([
      "Resource params for query(...) depend on state 'selectedFilter'. Use queryParams(...) if the value must survive a reload or be shared by URL; otherwise trigger query with its own `method` option instead of a state().",
    ]);
  });

  it('says nothing for an asyncProcess whose loader saves to storage', async () => {
    const messages = await lint(`
      import { asyncProcess, state } from '@craft-ts/core';

      const open = state('open', false);
      open();
      asyncProcess('save', {
        params: open,
        loader: async ({ params }) => localStorage.setItem('panel', params),
      });
      asyncProcess('restore', {
        params: open,
        loader: async () => localStorage.getItem('panel'),
      });
    `);

    expect(messages).toHaveLength(1);
  });

  it('reports a combination of state values through a local computed', async () => {
    const messages = await lint(`
      import { craftComputed, query, state } from '@craft-ts/core';

      const search = state('search', '');
      const page = state('page', 1);
      const params = craftComputed('params', () => ({
        search: search(),
        page: page(),
      }));
      query('users', { params, loader: loadUsers });
    `);

    expect(messages).toEqual([
      "Resource params for query(...) depend on state 'page, search'. Use queryParams(...) if the value must survive a reload or be shared by URL; otherwise trigger query with its own `method` option instead of a state().",
    ]);
  });

  it('reports the state alias of an insertion context read in resource params', async () => {
    const messages = await lint(`
      import { query, state } from '@craft-ts/core';

      state('search', '', function* ({ state: current }) {
        yield* query('users', { params: () => current(), loader: loadUsers });
      });
    `);

    expect(messages).toEqual([
      "Resource params for query(...) depend on state 'search'. Use queryParams(...) if the value must survive a reload or be shared by URL; otherwise trigger query with its own `method` option instead of a state().",
    ]);
  });

  it('leaves an insertion context that does not read its state alias', async () => {
    const messages = await lint(`
      import { query, state } from '@craft-ts/core';

      state('search', '', function* ({ state: current, set }) {
        yield* query('users', { params: () => ({}), loader: loadUsers });
      });
    `);

    expect(messages).toEqual([]);
  });

  it('reports asyncProcess params and allows unrelated state or queryParams', async () => {
    const messages = await lint(`
      import { asyncProcess, queryParams, state } from '@craft-ts/core';

      const panelState = state('panelState', 'closed');
      const search = state('search', '');
      const routeFilters = queryParams('filters', { state: {} });
      search();
      asyncProcess('search', {
        params: () => search(),
        loader: runSearch,
      });
      query('users', { params: routeFilters, loader: loadUsers });
    `);

    expect(messages).toEqual([
      "Resource params for asyncProcess(...) depend on state 'search'. Use queryParams(...) if the value must survive a reload or be shared by URL; otherwise trigger asyncProcess with its own `method` option instead of a state().",
    ]);
  });
});

async function lint(source: string): Promise<string[]> {
  const linter = new RuleLinter({
    plugins: { local: { rules: { rule: rule } } },
    rules: { 'local/rule': 'error' },
  });

  const [result] = linter.lintText(source, 'fixture.ts');
  return result.messages.map((message) => message.message);
}
