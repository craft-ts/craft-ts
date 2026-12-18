import { createRequire } from 'node:module';
import tsParser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const plugin = createRequire(import.meta.url)('./index.cjs');
const rule = 'craft-ts/no-query-params-outside-route';

const lint = (code: string, filename = 'feature.ts') =>
  new Linter().verify(
    code,
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser },
      plugins: { 'craft-ts': plugin },
      rules: { [rule]: 'warn' },
    },
    { filename },
  );

const call = `
  yield* queryParams('filters', {
    state: { page: { fallbackValue: 1, codec } },
  });
`;

describe('no-query-params-outside-route', () => {
  it.each(['recommended', 'plainFrontend'])('is a warning in %s', (preset) => {
    expect(plugin.configs[preset].rules[rule]).toBe('warn');
  });

  it('reports a queryParams call and tells where to declare it', () => {
    const messages = lint(`
      import { craftService, queryParams } from '@craft-ts/core';
      export const { Filters } = craftService(
        { name: 'Filters', providedIn: 'toProvide' },
        function* () { ${call} },
      );
    `);

    expect(messages).toEqual([
      expect.objectContaining({
        ruleId: rule,
        messageId: 'declareOnRoute',
        severity: 1,
      }),
    ]);
    expect(messages[0].message).toContain('routeQueryParams(...)');
    expect(messages[0].message).toContain('`queryParams` array');
    expect(messages[0].message).toContain(
      'eslint-disable-next-line craft-ts/no-query-params-outside-route -- <reason>',
    );
    expect(messages[0].fix).toBeUndefined();
  });

  it('follows an aliased import and a namespace import', () => {
    expect(
      lint(`
        import { queryParams as urlState } from '@craft-ts/core';
        function* a() { yield* urlState('a', { state: {} }); }
      `),
    ).toEqual([expect.objectContaining({ messageId: 'declareOnRoute' })]);
    expect(
      lint(`
        import * as craft from '@craft-ts/core';
        function* a() { yield* craft.queryParams('a', { state: {} }); }
      `),
    ).toEqual([expect.objectContaining({ messageId: 'declareOnRoute' })]);
  });

  it.each([
    [
      'a routeQueryParams definition',
      `import { routeQueryParams } from '@craft-ts/core';
       export const filters = routeQueryParams('filters', { state: {} });`,
    ],
    [
      'a queryParams of another package',
      `import { queryParams } from 'other-lib';
       function* a() { yield* queryParams('a', { state: {} }); }`,
    ],
    [
      'a local function with that name',
      `const queryParams = (name: string) => name;
       queryParams('a');`,
    ],
    [
      'a queryParams that is only named',
      `import { queryParams } from '@craft-ts/core';
       export const primitive = queryParams;`,
    ],
  ])('leaves %s alone', (_label, code) => {
    expect(lint(code)).toEqual([]);
  });

  it('leaves a spec alone', () => {
    expect(
      lint(
        `import { queryParams } from '@craft-ts/core';
         function* a() { ${call} }`,
        'feature.spec.ts',
      ),
    ).toEqual([]);
  });

  it('is silenced by a disable comment that carries its reason', () => {
    const messages = new Linter().verify(
      `
        import { queryParams } from '@craft-ts/core';
        function* a() {
          // eslint-disable-next-line craft-ts/no-query-params-outside-route -- the review app has no router
          yield* queryParams('a', { state: {} });
        }
      `,
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tsParser },
        plugins: { 'craft-ts': plugin },
        rules: { [rule]: 'warn' },
      },
      { filename: 'feature.ts' },
    );
    expect(messages).toEqual([]);
  });
});
