import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-imperative-stream-actions.cjs');
const plugin = require('./index.cjs');

describe('no-imperative-stream-actions', () => {
  it('is enabled in the recommended config', () => {
    expect(
      plugin.configs.recommended.rules[
        'craft-ts/no-imperative-stream-actions'
      ],
    ).toBe('error');
  });

  it('reports source emissions inside imported and namespaced stream callbacks', async () => {
    const messages = await lint(`
      import { tap } from '@craft-ts/stream';
      import * as Stream from '@craft-ts/stream';
      declare const tick$: { emit(): void };
      declare const stream: { pipe(...operators: unknown[]): unknown };

      stream.pipe(tap(() => tick$.emit()));
      stream.pipe(Stream.map(() => { tick$.emit(); return 1; }));
    `);

    expect(messages).toEqual([
      'Do not emit into a source$ from a stream callback. Map the timed value into an event and merge it into the shared event stream.',
      'Do not emit into a source$ from a stream callback. Map the timed value into an event and merge it into the shared event stream.',
    ]);
  });

  it('reports calls to another insertion from stream callbacks', async () => {
    const messages = await lint(`
      import { state } from '@craft-ts/core';
      import { tap } from '@craft-ts/stream';
      declare const stream: { pipe(...operators: unknown[]): unknown };
      const count = yield* state('count', 0);
      stream.pipe(tap(() => count.update((value) => value + 1)));
    `);

    expect(messages).toEqual([
      'Do not call state.update() from a stream callback. Handle the transition in the owning primitive insertion; use a suitable event source or asyncProcess for timed work.',
    ]);
  });

  it('allows pure stream transformations and actions outside stream callbacks', async () => {
    const messages = await lint(`
      import { state, source$ } from '@craft-ts/core';
      import { map, tap } from '@craft-ts/stream';
      declare const stream: { pipe(...operators: unknown[]): unknown };
      const count = yield* state('count', 0);
      const tick$ = yield* source$<void>('tick$');
      stream.pipe(map((value: number) => value + 1), tap((value) => console.log(value)));
      tick$.emit();
      count.update((value) => value + 1);
    `);

    expect(messages).toEqual([]);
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
