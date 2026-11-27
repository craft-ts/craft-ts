import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./prefer-dot-notation-in-event-binding.cjs');

describe('prefer-dot-notation-in-event-binding', () => {
  it('reports and fixes a statically named bracket reference', async () => {
    const source = `
      declare function craftComponent(...args: unknown[]): unknown;
      declare function button(props: unknown): unknown;
      declare const CounterView: { addOne: () => void };

      craftComponent('Counter', {}, () =>
        button({ click: CounterView['addOne'] }),
      );
    `;

    const result = await lintFixture(source);
    expect(result.messages).toEqual([
      'Pass the event callback as a reference (for example, `click: CounterView.addOne`), without `[]` or `()`. The template binds it; it does not run it.',
    ]);

    const fixed = await lintFixture(source, true);
    expect(fixed.messages).toEqual([]);
    expect(fixed.output).toContain('click: CounterView.addOne');
  });

  it('reports and fixes a call that would run while rendering', async () => {
    const source = `
      declare function craftComponent(...args: unknown[]): unknown;
      declare function button(props: unknown): unknown;
      declare const CounterView: { addOne: () => void };

      craftComponent('Counter', {}, () =>
        button({ click: CounterView.addOne() }),
      );
    `;

    const result = await lintFixture(source);
    expect(result.messages).toEqual([
      'Pass the event callback as a reference (for example, `click: CounterView.addOne`), without `[]` or `()`. The template binds it; it does not run it.',
    ]);

    const fixed = await lintFixture(source, true);
    expect(fixed.messages).toEqual([]);
    expect(fixed.output).toContain('click: CounterView.addOne');
  });

  it('keeps direct references and non-event bindings unchanged', async () => {
    const result = await lintFixture(`
      declare function craftComponent(...args: unknown[]): unknown;
      declare function button(props: unknown): unknown;
      declare const CounterView: { addOne: () => void };

      craftComponent('Counter', {}, () => button({ click: CounterView.addOne }));
      craftComponent('Counter', {}, () => button({ value: CounterView['addOne'] }));
    `);

    expect(result.messages).toEqual([]);
  });
});

async function lintFixture(
  source: string,
  fix = false,
): Promise<{ messages: string[]; output?: string }> {
  const eslint = new ESLint({
    cwd: process.cwd(),
    overrideConfigFile: true,
    fix,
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

  const results = await eslint.lintText(source, { filePath: 'fixture.ts' });
  return {
    messages: results.flatMap((result) =>
      result.messages.map((message) => message.message),
    ),
    output: results[0]?.output,
  };
}
