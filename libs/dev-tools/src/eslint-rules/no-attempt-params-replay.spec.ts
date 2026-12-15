import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./no-attempt-params-replay.cjs');

const lint = (code: string) =>
  new Linter().verify(
    code,
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tsParser },
      plugins: { craft: { rules: { 'no-attempt-params-replay': rule } } },
      rules: { 'craft/no-attempt-params-replay': 'error' },
    },
    { filename: 'orders.ts' },
  );

const reaction = (body: string, parameter = 'event') => `
  import { mutation, on$, query, state } from '@craft-ts/core';
  function* service(details: any, placeOrder: any, search: any, cache: any) {
    yield* on$(details.events$, function* (${parameter}) {
      ${body}
    });
  }
`;

describe('no-attempt-params-replay', () => {
  it.each([
    [
      'filing the answer under its params',
      `if (event.type === 'resolved') yield* cache.update((c: any) => ({ ...c, [event.params]: event.value }));`,
    ],
    [
      'reading params to describe what is sent',
      `if (event.type === 'started') yield* cache.set([event.params.sku]);`,
    ],
    [
      'a reload that does not look at the params',
      `if (event.type === 'failed') details.reload();`,
    ],
    [
      'a mutate with its own data',
      `if (event.type === 'resolved') placeOrder.mutate({ sku: 'tea' });`,
    ],
  ])('accepts %s', (_name, body) => {
    expect(lint(reaction(body))).toEqual([]);
  });

  it('accepts params used outside an events$ reaction', () => {
    expect(
      lint(`
        function run(details: any, order: { params: string }) {
          details.call(order.params);
        }
      `),
    ).toEqual([]);
  });

  it.each([
    ['mutate', `placeOrder.mutate(event.params)`],
    ['call', `details.call(event.params)`],
    ['method', `search.method(event.params)`],
    ['emit', `retry$.emit(event.params)`],
    [
      'a value computed from the params',
      `placeOrder.mutate({ ...event.params, quantity: 1 })`,
    ],
  ])('reports %s fed with event.params', (_name, body) => {
    const messages = lint(reaction(`if (event.type === 'failed') ${body};`));
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toContain('replays the attempt by hand');
  });

  it('follows a destructuring and an alias', () => {
    expect(
      lint(
        reaction(`
          const { params } = event;
          const again = { sku: params.sku };
          placeOrder.mutate(again);
        `),
      ),
    ).toHaveLength(1);
    expect(
      lint(reaction(`placeOrder.mutate(sku);`, '{ type, params: sku }')),
    ).toHaveLength(1);
    expect(
      lint(reaction(`const e = event; details.call(e.params);`)),
    ).toHaveLength(1);
  });

  it('reports a reload decided by the params', () => {
    expect(
      lint(reaction(`if (event.params.stale) details.reload();`)),
    ).toHaveLength(1);
    expect(
      lint(reaction(`event.params.stale && details.reload();`)),
    ).toHaveLength(1);
  });

  it('reports the same replay from a subscribe on events$', () => {
    expect(
      lint(`
        function wire(placeOrder: any) {
          placeOrder.events$.subscribe((event: any) => {
            if (event.type === 'failed') placeOrder.mutate(event.params);
          });
        }
      `),
    ).toHaveLength(1);
  });

  it('does not follow a shadowed or unrelated name', () => {
    expect(
      lint(
        reaction(`const params = 1; void params; placeOrder.mutate(params);`),
      ),
    ).toEqual([]);
  });
});
