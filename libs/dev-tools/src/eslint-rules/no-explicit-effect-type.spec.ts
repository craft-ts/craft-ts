import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-explicit-effect-type.cjs');

describe('no-explicit-effect-type', () => {
  it('reports and autofixes an annotated Effect.gen variable', async () => {
    const result = await lint(
      `
        import { Effect } from 'effect';
        declare const Database: { readonly key: unique symbol };
        export const getData: Effect.Effect<readonly string[], never, typeof Database> =
          Effect.gen(function* () {
            return ['value'];
          });
      `,
      true,
    );

    expect(result.messages).toEqual([]);
    expect(result.output).toContain(
      `export const getData =\n          Effect.gen`,
    );
  });

  it('reports and autofixes an annotated function returning Effect.gen', async () => {
    const result = await lint(
      `
        import { Effect } from 'effect';
        export const load = (): Effect.Effect<string> =>
          Effect.gen(function* () {
            return 'value';
          });
      `,
      true,
    );

    expect(result.messages).toEqual([]);
    expect(result.output).toContain(
      `export const load = () =>\n          Effect.gen`,
    );
  });

  it('requires mutationEffect type arguments to be inferred from its imported API', async () => {
    const result = await lint(`
      import { mutationEffect as mutate } from '@craft-ts/effect';
      mutate<string, never>('save', {});
    `);

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].message).toContain('Let mutationEffect infer');
    expect(result.messages[0].suggestions).toBeUndefined();
  });

  it('requires inference with namespace imports and keeps explicit type arguments unmodified', async () => {
    const source = `import * as craftEffect from '@craft-ts/effect';
      craftEffect.mutationEffect<'save'>('save', {});
      craftEffect.mutationEffect('save', {});`;
    const result = await lint(source, true);
    expect(result.messages).toEqual([
      expect.objectContaining({ messageId: 'mutationEffect' }),
    ]);
    expect(result.output).toBeUndefined();
  });

  it('respects shadowed bindings and unrelated mutationEffect names', async () => {
    const result = await lint(`
      import { mutationEffect } from '@craft-ts/effect';
      mutationEffect<string>('save', {});
      function local(mutationEffect: (x: string) => void) {
        mutationEffect<string>('save');
      }
      import { mutationEffect as other } from 'other';
      other<string>('save');
    `);

    expect(result.messages).toHaveLength(1);
  });

  it('keeps explicit Effect types used as contracts', async () => {
    const result = await lint(`
      import { Effect } from 'effect';
      type Repository = {
        readonly load: () => Effect.Effect<string>;
      };
      declare const repository: Repository;
      const load: Effect.Effect<string> = repository.load();
    `);

    expect(result.messages).toEqual([]);
  });
});

async function lint(source: string, fix = false) {
  const eslint = new ESLint({
    fix,
    overrideConfigFile: true,
    overrideConfig: [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tsParser as unknown as Linter.Parser,
          parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
        },
        plugins: { local: { rules: { effect: rule as never } } },
        rules: { 'local/effect': 'error' },
      },
    ],
  });

  const [result] = await eslint.lintText(source, { filePath: 'fixture.ts' });
  return result;
}
