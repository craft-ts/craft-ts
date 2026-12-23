import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rule = require('./no-render-writes.cjs');

describe('no-render-writes', () => {
  it('reports writes in a component template and a render binding', async () => {
    const result = await lintFixture(`
      craftComponent('Counter', function* () {
        const { count } = yield* CounterView();
        count.set(1);
        return p(() => {
          count.update(value => value + 1);
          return count();
        });
      });
    `);

    expect(result).toEqual([
      'Do not call set() while rendering a Craft template. Move the write to a DOM event, output, mutation, or explicit business effect.',
      'Do not call update() while rendering a Craft template. Move the write to a DOM event, output, mutation, or explicit business effect.',
    ]);
  });

  it('allows writes from DOM events and output callbacks', async () => {
    const result = await lintFixture(`
      craftComponent('Counter', function* () {
        const { count } = yield* CounterView();
        return div([
          button({ click: () => count.update(value => value + 1) }, '+'),
          Child({ onReset: () => count.set(0) }),
        ]);
      });
    `);

    expect(result).toEqual([]);
  });

  it('reports a nested component template only once', async () => {
    const result = await lintFixture(`
      craftComponent('Parent', () => {
        const Child = craftComponent('Child', function* () {
          const { count } = yield* CounterView();
          count.set(1);
          return p('child');
        });
        return Child();
      });
    `);

    expect(result).toEqual([
      'Do not call set() while rendering a Craft template. Move the write to a DOM event, output, mutation, or explicit business effect.',
    ]);
  });
});

async function lintFixture(source: string): Promise<string[]> {
  const linter = new RuleLinter({
    plugins: { local: { rules: { rule: rule } } },
    rules: { 'local/rule': 'error' },
  });
  const [result] = linter.lintText(source, 'fixture.ts');
  return result.messages.map((message) => message.message);
}
