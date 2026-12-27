import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';

const require = createRequire(import.meta.url);
const rule = require('./no-early-read-in-component-inputs.cjs');
const recommended = require('./recommended-config.cjs');

async function lint(code: string) {
  const linter = new RuleLinter({
    rules: { 'craft-ts/no-early-read-in-component-inputs': 'error' },
    plugins: {
      'craft-ts': { rules: { 'no-early-read-in-component-inputs': rule } },
    },
  });
  const [result] = await linter.lintText(code, 'view.ts');
  return result.messages.map((message) => message.message);
}

describe('no-early-read-in-component-inputs', () => {
  it('reports a value read once and handed to a child', async () => {
    const messages = await lint(`
      craftComponent('view', function* () {
        const size = yield* currentSize();
        const user = yield* View.user();
        return div([
          Badge({ size, label: user.name, title: \`for \${size}\` }),
          Badge({ count: yield* View.count() }),
        ]);
      });
    `);

    expect(messages.map((message) => message.split('`')[1])).toEqual([
      'size',
      'label',
      'title',
      'count',
    ]);
  });

  it('looks into a generic component too', async () => {
    const messages = await lint(`
      craftGenericComponent('table', function* <T>(inputs) {
        const size = yield* currentSize();
        return div([Badge({ size })]);
      }, callProps);
    `);

    expect(messages).toHaveLength(1);
  });

  it('accepts readers, plain values and reads made in a later function', async () => {
    const messages = await lint(`
      craftComponent('view', function* () {
        const { size } = yield* BadgeView();
        const store = yield* BadgeStore({ size: yield* current() });
        const draft = yield* state('draft', '');
        return div([
          Badge({ size, value: draft, label: 'fixed', count: store.count }),
          Badge({
            size: function* () {
              return yield* size();
            },
            pick: () => undefined,
          }),
          div(function* () {
            const now = yield* size();
            return Badge({ size: now });
          }),
        ]);
      });
    `);

    expect(messages).toEqual([]);
  });

  it('is on in the recommended configuration', () => {
    expect(recommended['craft-ts/no-early-read-in-component-inputs']).toBe(
      'error',
    );
  });
});
