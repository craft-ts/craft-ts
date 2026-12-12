import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const name = 'prefer-stable-dynamic-providers';

async function lint(code: string) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tsParser as unknown as Linter.Parser },
        plugins: { 'craft-ts': plugin },
        rules: { [`craft-ts/${name}`]: 'warn' },
      },
    ],
  });
  const [result] = await eslint.lintText(code, { filePath: 'fixture.ts' });
  return result;
}

const IMPORT = "import { withDynamicProviders } from '@craft-ts/component';";

describe(name, () => {
  it.each([
    // The branches differ: nothing is proven independent of `when`.
    `withDynamicProviders((input) => ({
      when: function* () { return (yield* input.userId()) === '1'; },
      then: () => [provideService1()],
      else: () => [provideService2()],
    }));`,
    // The shared provider reads the inputs: it may depend on them.
    `withDynamicProviders((input) => ({
      when: () => true,
      then: () => [provideProfile({ id: input.userId })],
      else: () => [provideProfile({ id: input.userId })],
    }));`,
    // No else branch: there is nothing to compare.
    `withDynamicProviders(() => ({
      when: () => true,
      then: () => [provideService1()],
    }));`,
    // Not provably static: the factory is not an inline object.
    'withDynamicProviders(decide);',
  ])('accepts %s', async (call) => {
    const result = await lint(`${IMPORT}\n${call}`);
    expect(result.messages).toEqual([]);
  });

  it('warns about a provider both branches declare without reading the inputs', async () => {
    const result = await lint(`${IMPORT}
      withDynamicProviders((input) => ({
        when: function* () { return (yield* input.userId()) === '1'; },
        then: () => [provideShared(), provideService1()],
        else: () => [provideShared(), provideService2()],
      }));`);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({ severity: 1 });
    expect(result.messages[0].message).toContain('`provideShared()`');
    expect(result.messages[0].message).toContain('withProviders');
    expect(result.messages[0].fix).toBeUndefined();
  });

  it('ignores a local function with the same name', async () => {
    const result = await lint(`
      const withDynamicProviders = (value: unknown) => value;
      withDynamicProviders(() => ({
        then: () => [provideShared()],
        else: () => [provideShared()],
      }));`);
    expect(result.messages).toEqual([]);
  });

  it('does not recognise withDynamicProviders from Core', async () => {
    const result = await lint(`
      import { withDynamicProviders as bind } from '@craft-ts/core';
      import * as core from '@craft-ts/core';
      bind(() => ({ then: () => [provideShared()], else: () => [provideShared()] }));
      core.withDynamicProviders(() => ({ then: () => [provideShared()], else: () => [provideShared()] }));
    `);
    expect(result.messages).toEqual([]);
  });

  it('recognises a namespace import', async () => {
    const result = await lint(`import * as component from '@craft-ts/component';
      component.withDynamicProviders(() => ({
        when: () => true,
        then: () => [provideShared()],
        else: () => [provideShared()],
      }));`);
    expect(result.messages).toHaveLength(1);
  });
});
