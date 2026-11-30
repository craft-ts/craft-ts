import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-explicit-craft-insertion-type.cjs');

describe('no-explicit-craft-insertion-type', () => {
  it('reports parameter and return annotations on insertion callbacks', async () => {
    const messages = await lint(`
      import { insertQueryPipe } from '@craft-ts/core';

      type View = { readonly value: string };
      insertQueryPipe(
        function* ({ resource }: { resource: unknown }): Generator<View, void, unknown> {
          yield* craftExpose('value', String(resource));
        },
      );
    `);

    expect(messages).toEqual([
      'Do not annotate an insertion callback parameter explicitly: the Craft insertion pipe provides its context and must be allowed to infer it.',
      'Do not annotate an insertion callback return type explicitly: Craft must infer what the insertion yields so the primitive keeps its complete type.',
    ]);
  });

  it('allows inferred callbacks and unrelated function annotations', async () => {
    const messages = await lint(`
      import { insertStatePipe } from '@craft-ts/core';

      const format = (value: string): string => value;
      insertStatePipe(function* ({ state }) {
        yield* craftExpose('value', state);
      });
      unrelated(({ value }: { value: string }): string => value);
    `);

    expect(messages).toEqual([]);
  });

  it('follows aliased insertion pipe imports', async () => {
    const messages = await lint(`
      import { insertMutationPipe as pipe } from '@craft-ts/core';
      pipe(function* (context): Generator<never, void, unknown> {});
    `);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('return type explicitly');
  });

  it('checks craftPipe members, not its context', async () => {
    const messages = await lint(`
      import { craftPipe, state } from '@craft-ts/core';
      state('counter', 0, function* (context) {
        yield* craftPipe(context as never, function* ({ set }: { set: unknown }) {});
      });
    `);

    expect(messages).toEqual([
      'Do not annotate an insertion callback parameter explicitly: the Craft insertion pipe provides its context and must be allowed to infer it.',
    ]);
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
