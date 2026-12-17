import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { afterEach, describe, expect, it } from 'vitest';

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

const temporaryDirectories: string[] = [];
afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function lintTyped(files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), 'craft-fixed-providers-'));
  temporaryDirectories.push(directory);
  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: 'ES2022',
        module: 'preserve',
        moduleResolution: 'bundler',
        skipLibCheck: true,
        types: [],
      },
      include: Object.keys(files),
    }),
  );
  for (const [file, source] of Object.entries(files)) {
    await writeFile(join(directory, file), source);
  }
  const eslint = new ESLint({
    cwd: directory,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            project: './tsconfig.json',
            tsconfigRootDir: directory,
          },
        },
        plugins: { 'craft-ts': plugin },
        rules: { [`craft-ts/${name}`]: 'error' },
      },
    ],
  });
  const [result] = await eslint.lintFiles(['fixture.ts']);
  return result.messages.map(({ messageId }) => messageId);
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

  it('ignores local, foreign and shadowed homonyms of the operator', async () => {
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

  it.each(['@craft-ts/core', '@craft-ts/component'])(
    'reports a conditional list on a component imported from another file, through %s',
    async (moduleName) => {
      const result = await lint(`
        import { withProviders } from '${moduleName}';
        import { C } from './c';
        import { makeC } from './make-c';
        C.pipe(withProviders(() => flag ? [p()] : []));
        makeC().pipe(withProviders(() => flag ? [p()] : []));
        makeC().pipe(a, withProviders(() => providers));
        function render(component) {
          return component.pipe(withProviders(() => [...providers]));
        }
      `);
      expect(result.messages.map(({ messageId }) => messageId)).toEqual([
        'fixedList',
        'fixedList',
        'fixedList',
        'fixedList',
      ]);
    },
  );

  it('does not trust a shadowed component factory to prove anything', async () => {
    const result = await lint(`
      import { withProviders } from '@craft-ts/core';
      import { craftComponent as create } from '@craft-ts/component';
      function shadowedHost(create) {
        create('ShadowedHost', () => []).pipe(withProviders(() => providers));
      }
    `);
    expect(result.messages.map(({ messageId }) => messageId)).toEqual([
      'fixedList',
    ]);
  });

  it('accepts a fixed list on a receiver it cannot resolve', async () => {
    const result = await lint(`
      import { withProviders } from '@craft-ts/core';
      import { C } from './c';
      C.pipe(withProviders(() => [provideA(), provideB({ id })]));
    `);
    expect(result.messages).toEqual([]);
  });

  it('resolves an imported receiver by its type when type information exists', async () => {
    const files = {
      'hosts.ts': `
        declare const CRAFT_COMPONENT: unique symbol;
        export const Component: { readonly [CRAFT_COMPONENT]: true; pipe(operator: unknown): unknown } = null as never;
        export const App: { providers: unknown[]; pipe(operator: unknown): unknown } = null as never;
        export const Untyped: any = null;
      `,
      'fixture.ts': `
        import { withProviders } from '@craft-ts/core';
        import { Component, App, Untyped } from './hosts';
        Component.pipe(withProviders(() => flag ? [p()] : []));
        App.pipe(withProviders(() => flag ? [p()] : []));
        Untyped.pipe(withProviders(() => flag ? [p()] : []));
      `,
    };
    // Reported: the component, and the receiver typed `any`. Not reported:
    // the application, proven by its type.
    expect(await lintTyped(files)).toEqual(['fixedList', 'fixedList']);
  });

  it('reports a standalone operator whose host is unknown', async () => {
    const result = await lint(`
      import { withProviders } from '@craft-ts/core';
      export const deferred = withProviders(() => [...providers]);
    `);
    expect(result.messages.map(({ messageId }) => messageId)).toEqual([
      'fixedList',
    ]);
  });

  it('does not report a receiver proven to be a primitive or an application', async () => {
    const result = await lint(`
      import { withProviders } from '@craft-ts/core';
      import * as core from '@craft-ts/core';
      import { craftAppConfig, craftMethod, state, query, mutation, asyncProcess } from '@craft-ts/core';
      const app = craftAppConfig().pipe(withProviders(() => []));
      app.pipe(withProviders(() => flag ? [a()] : []));
      craftMethod('m', function* () {}).pipe(withProviders(() => providers));
      state('s', 0).pipe(withProviders(() => providers));
      query('q', {}).pipe(withProviders(() => providers));
      mutation('m', {}).pipe(withProviders(() => providers));
      asyncProcess('a', {}).pipe(withProviders(() => providers));
      core.craftAppConfig().pipe(withProviders(() => providers));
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
    expect(plugin.configs.recommended.rules[`craft-ts/${name}`]).toBe('error');
  });
});
