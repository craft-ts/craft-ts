import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const name = 'require-fixed-component-provider-list';
const rule = plugin.rules[name];

async function lint(code: string) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    fix: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tsParser as unknown as Linter.Parser },
        plugins: { 'craft-ts': plugin },
        rules: { [`craft-ts/${name}`]: 'error' },
      },
    ],
  });
  const [result] = await eslint.lintText(code, { filePath: 'fixture.ts' });
  return result;
}

function lintComponent(factory: string) {
  return lint(`
    import { craftComponent } from '@craft-ts/component';
    import { withProviders } from '@craft-ts/core';
    craftComponent('Example', () => []).pipe(withProviders(${factory}));
  `);
}

describe(name, () => {
  it.each([
    '() => []',
    '({ id }) => [provideContext({ id })]',
    '({ id, enabled }) => [provideContext({ id, enabled }), provideOther()]',
    '({ id }) => [provideContext({ id: () => id() ? "a" : "b" })]',
    '({ id }) => [provideContext({ id: id || fallback, ...config })]',
    '() => [knownProvider, providers.context(), [provideOther()]]',
    '() => [{ provide: TOKEN, useFactory: () => enabled ? first : second }]',
  ])('accepts %s', async (factory) => {
    const result = await lintComponent(factory);
    expect(result.messages).toEqual([]);
  });

  it.each([
    '() => providers',
    'factory',
    'function () { return [provideContext()]; }',
    '() => { return [provideContext()]; }',
    'async () => [provideContext()]',
    '() => flag ? [provideContext()] : []',
    '() => flag && [provideContext()]',
    '() => providers || [provideContext()]',
    '() => providers ?? [provideContext()]',
    '() => [...providers]',
    '() => [[...providers]]',
    '() => [flag ? provideA() : provideB()]',
    '() => [flag && provideContext()]',
    '() => [(flag ? provideA : provideB)()]',
    '() => [providers[flag ? "a" : "b"]()]',
    '() => [provideContext()].filter(Boolean)',
    '() => providers.map(provideContext)',
    '() => [provideA()].concat([provideB()])',
    '() => Array.of(provideContext())',
    '() => [providers.map(provideContext)]',
    '() => [providers.filter(Boolean)]',
    '() => [providers.concat(others)]',
    '() => [providers.toSorted(compare)]',
    '() => [Array.from(providers)]',
    '() => [Array.of(provideContext())]',
    '() => [(flag, provideContext())]',
    '() => [, provideContext()]',
    '() => [(flag ? provideA() : provideB()) as Provider]',
    '() => [provideContext()] as const',
  ])('rejects %s without fixing it', async (factory) => {
    const result = await lintComponent(factory);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].messageId).toBe('fixedList');
    expect(result.messages[0].message).toContain('pass reactive readers');
    expect(result.output).toBeUndefined();
    expect(result.messages[0].suggestions).toBeUndefined();
  });

  it.each(['@craft-ts/core', '@craft-ts/component'])(
    'recognizes renamed and namespace imports from %s',
    async (moduleName) => {
      const result = await lint(`
      import { withProviders as bind } from '${moduleName}';
      import * as craft from '${moduleName}';
      import * as component from '@craft-ts/component';
      import { craftComponent as create } from '@craft-ts/component';
      create('Direct', () => []).pipe(bind(() => providers));
      const Original = component['craftComponent']('Named', () => []);
      const Alias = Original.pipe(bind(() => []));
      Alias.pipe(craft.withProviders(() => providers));
      Alias['pipe']((craft['withProviders'](() => providers) as Operator));
    `);
      expect(result.messages.map(({ messageId }) => messageId)).toEqual([
        'fixedList',
        'fixedList',
        'fixedList',
      ]);
    },
  );

  it('ignores local, foreign and shadowed homonyms', async () => {
    const result = await lint(`
      import { withProviders as imported } from '@craft-ts/core';
      import * as craft from '@craft-ts/core';
      import { withProviders as foreign } from './domain';
      import { craftComponent as create } from '@craft-ts/component';
      const withProviders = (factory) => factory();
      create('Homonyms', () => []).pipe(withProviders(() => providers), foreign(() => providers));
      function local(imported, craft) {
        create('ShadowedOperator', () => []).pipe(imported(() => providers), craft.withProviders(() => providers));
      }
      function shadowedHost(create) {
        create('ShadowedHost', () => []).pipe(imported(() => providers));
      }
    `);
    expect(result.messages).toEqual([]);
  });

  it.each(['@craft-ts/core', '@craft-ts/component'])(
    'does not apply the component invariant to application or primitive providers from %s',
    async (moduleName) => {
      const result = await lint(`
        import { withProviders as bind } from '${moduleName}';
        import { craftAppConfig as app, query } from '@craft-ts/core';
        import * as core from '@craft-ts/core';
        app().pipe(bind(() => [...provideCraftDevTools(), provideBus()]));
        const config = app().pipe(bind(() => []));
        config.pipe(bind(() => providers));
        query('query', {}).pipe(bind(() => [...providers]));
        core.state('state', {}).pipe(bind(() => condition ? providers : []));
      `);
      expect(result.messages).toEqual([]);
    },
  );

  it('does not report a Core operator without a proven component receiver', async () => {
    const result = await lint(`
      import { withProviders } from '@craft-ts/core';
      import { External } from './other-file';
      const deferred = withProviders(() => [...providers]);
      External.pipe(withProviders(() => providers));
    `);
    expect(result.messages).toEqual([]);
  });

  it('preserves the legacy standalone component operator diagnostic', async () => {
    const result = await lint(`
      import { withProviders } from '@craft-ts/component';
      withProviders(() => providers);
    `);
    expect(result.messages.map(({ messageId }) => messageId)).toEqual([
      'fixedList',
    ]);
  });

  it('is exported and enabled at error in the recommended and Effect presets', () => {
    expect(rule.meta.fixable).toBeUndefined();
    expect(plugin.configs.recommended.rules[`craft-ts/${name}`]).toBe('error');
    expect(plugin.configs.effect.rules[`craft-ts/${name}`]).toBe('error');
  });
});
