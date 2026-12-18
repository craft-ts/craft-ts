import { createRequire } from 'node:module';
import { ESLint, type Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-dom-closest-in-template-handler.cjs');

const MESSAGE = `\`.closest(...)\` in a template event handler finds the item through the DOM. Let the item hand its data to one action by closure: \`click: function* () { yield* todos.remove((yield* todo()).id) }\`. The action takes the id, not the Event.`;

describe('no-dom-closest-in-template-handler', () => {
  it('reports closest in an inline template event handler', async () => {
    const messages = await lint(`
      import { craftComponent } from '@craft-ts/core';

      declare function button(...args: unknown[]): unknown;
      declare const todos: { remove(id: string): Generator };

      craftComponent('Row', () => button({
        value: 'a',
        *click(event: Event) {
          const row = (event.target as Element).closest('button');
          yield* todos.remove(row?.value ?? '');
        },
      }));
    `);

    expect(messages).toEqual([MESSAGE]);
  });

  it('reports closest in a generator prop run on a gesture', async () => {
    const messages = await lint(`
      import { craftComponent } from '@craft-ts/core';

      declare function toolbarAction(...args: unknown[]): unknown;

      craftComponent('Bar', () => toolbarAction({
        trigger: function* (event: Event) {
          (event.currentTarget as Element).closest('li');
        },
      }));
    `);

    expect(messages).toEqual([MESSAGE]);
  });

  it('allows the item to hand its own data to one action', async () => {
    const messages = await lint(`
      import { craftComponent } from '@craft-ts/core';

      declare function button(...args: unknown[]): unknown;
      declare function forNode(...args: unknown[]): unknown;
      declare const todos: { remove(id: number): Generator };

      craftComponent('Rows', () => forNode([], { track: (todo: { id: number }) => todo.id }, (todo: () => Generator<unknown, { id: number }, unknown>) =>
        button({
          *click() {
            yield* todos.remove((yield* todo()).id);
          },
        }),
      ));
    `);

    expect(messages).toEqual([]);
  });

  it('leaves DOM infrastructure outside Craft handlers alone', async () => {
    const messages = await lint(`
      import { craftMethod } from '@craft-ts/core';

      declare function button(...args: unknown[]): unknown;
      declare function craftComponent(...args: unknown[]): unknown;

      // A plain module function, a document listener, a DOM helper.
      export function insideMenu(event: PointerEvent, id: string) {
        return (event.target as Element | null)?.closest('[data-menu="' + id + '"]');
      }
      document.addEventListener('pointerdown', (event) => {
        (event.target as Element).closest('[data-menu]');
      });
      // A craftMethod callback finding a chip inside rich text: not an item.
      craftComponent('Plain', () => button({
        'aria-label': () => document.body.closest('main')?.id,
      }));
      craftMethod('preview', function* (event: Event) {
        (event.target as Element).closest('[data-mention]');
      });
      // A callback that is not an event handler of a Craft template.
    `);

    expect(messages).toEqual([]);
  });

  it('does not enter a nested craftComponent twice', async () => {
    const messages = await lint(`
      import { craftComponent } from '@craft-ts/core';

      declare function button(...args: unknown[]): unknown;
      declare function div(...args: unknown[]): unknown;

      craftComponent('Outer', () => div(
        craftComponent('Inner', () => button({
          click: (event: Event) => (event.target as Element).closest('li'),
        })),
      ));
    `);

    expect(messages).toEqual([MESSAGE]);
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
  return result.messages.map((entry) => entry.message);
}
