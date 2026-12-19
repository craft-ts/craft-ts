import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const rule = require('./require-primitive-context.cjs');

describe('require-primitive-context', () => {
  it('reports a consumed primitive created at module scope', async () => {
    const result = await lint(`
      import { craftUse, state } from '@craft-ts/core';

      const records = craftUse(state('records', []));
    `);

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].message).toContain(
      "'state(...)' must be created inside",
    );
  });

  it('allows primitives inside Craft hosts', async () => {
    const result = await lint(`
      import { craftComponent } from '@craft-ts/component';
      import {
        craftGen,
        craftRoute,
        craftRoutes,
        craftService,
        mutation,
        query,
        state,
      } from '@craft-ts/core';

      const component = craftComponent('Component', function* () {
        yield* state('value', 0);
        return [];
      });
      const service = craftService({ name: 'Service', providedIn: 'global' }, function* () {
        const value = yield* state('value', 0);
        const users = yield* query('users', { params: value, loader: async () => [] });
        const save = yield* mutation('save', { method: (input) => input, loader: async () => true });
        return { value, users, save };
      });
      const generator = craftGen(function* () {
        return yield* state('value', 0);
      });
      const routes = craftRoutes('demo', [{
        path: 'value',
        ...craftRoute({ loadComponent: () => state('value', 0) }),
      }]);
    `);

    expect(result.messages).toEqual([]);
  });

  it('allows lazy queryParams definitions at module scope and in route lists', async () => {
    const result = await lint(`
      import { craftRoute, craftRoutes, queryParams } from '@craft-ts/core';

      export const shared = queryParams('shared', { state: {} });
      const routes = craftRoutes('demo', [
        craftRoute('search', {
          queryParams: [queryParams('search', { state: {} })],
        }),
      ]);
    `);

    expect(result.messages).toEqual([]);
  });

  it('reports a query declared in the insertion of a state', async () => {
    const result = await lint(`
      import { craftService, query, state } from '@craft-ts/core';

      craftService({ name: 'Search', providedIn: 'global' }, function* () {
        yield* state('search', '', function* ({ state: current }) {
          yield* query('users', { params: () => current(), loader: async () => [] });
        });
      });
    `);

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].message).toContain(
      "'query(...)' is declared inside the insertion of 'state(...)'",
    );
    expect(result.messages[0].message).toContain('service level');
    expect(result.messages[0].message).toContain(
      'identifier + insertQueryCache',
    );
  });

  it('reports primitives declared in the insertion of a query, a mutation or an insert helper', async () => {
    const result = await lint(`
      import {
        asyncProcess,
        craftService,
        insertSelect,
        mutation,
        query,
        queryParams,
      } from '@craft-ts/core';

      craftService({ name: 'Search', providedIn: 'global' }, function* () {
        yield* query('users', { loader: async () => [] }, function* () {
          yield* mutation('save', { loader: async () => true });
        });
        yield* mutation('remove', { loader: async () => true }, function* () {
          yield* asyncProcess('after', { loader: async () => true });
        });
        yield* insertSelect(function* () {
          yield* queryParams('filters', { state: {} });
        });
      });
    `);

    expect(result.messages.map((message) => message.message)).toEqual([
      expect.stringContaining(
        "'mutation(...)' is declared inside the insertion of 'query(...)'",
      ),
      expect.stringContaining(
        "'asyncProcess(...)' is declared inside the insertion of 'mutation(...)'",
      ),
      expect.stringContaining(
        "'queryParams(...)' is declared inside the insertion of 'insertSelect(...)'",
      ),
    ]);
  });

  it('keeps a state allowed in an insertion and the service level untouched', async () => {
    const result = await lint(`
      import { craftPipe, craftService, mutation, query, state } from '@craft-ts/core';

      craftService({ name: 'Search', providedIn: 'global' }, function* () {
        yield* state('search', '', function* (context) {
          yield* state('draft', '');
          yield* craftPipe(context, function* () {});
        });
        yield* query('users', {
          loader: async () => {
            return mutation('inConfig', { loader: async () => true });
          },
        });
      });
    `);

    expect(result.messages).toEqual([]);
  });

  it('does not report readers, local functions, or nested primitive configuration', async () => {
    const result = await lint(`
      import { query, state } from '@craft-ts/core';

      const local = (value) => value;
      const read = ({ state }) => state().value;
      const config = { loader: () => state().value };
      const localResult = local(state(1));
    `);

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].message).toContain("'state(...)'");
  });
});

async function lint(code: string) {
  const root = await mkdtemp(join(tmpdir(), 'require-primitive-context-'));
  try {
    await writeFile(join(root, 'input.ts'), code);
    const { ESLint } = await import('eslint');
    const eslint = new ESLint({
      cwd: root,
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ['**/*.ts'],
          languageOptions: {
            parser: tsParser as unknown as Linter.Parser,
            parserOptions: {
              ecmaVersion: 'latest',
              sourceType: 'module',
            },
          },
          plugins: { local: { rules: { required: rule as never } } },
          rules: { 'local/required': 'error' },
        },
      ],
    });
    const [result] = await eslint.lintFiles(['input.ts']);
    return result;
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}
