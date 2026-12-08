import { describe, expect, it } from 'vitest';
import { formatValue, previewValue, serializeValue } from './serialize';

/** What `postMessage` would do with it: throws on what cannot be cloned. */
const clone = <T>(value: T): T => structuredClone(value);

describe('serializing application values', () => {
  it('keeps JSON data as it is', () => {
    const value = { items: [1, 'two', true, null], nested: { ok: 1 } };
    expect(serializeValue(value)).toEqual({
      $t: 'object',
      entries: [
        ['items', { $t: 'array', items: [1, 'two', true, null], length: 4 }],
        ['nested', { $t: 'object', entries: [['ok', 1]], size: 1 }],
      ],
      size: 2,
    });
  });

  it('turns what cannot be cloned into tagged plain data', () => {
    class Cart {
      readonly lines = 2;
      readonly total = () => 3;
    }
    function signal() {
      return 1;
    }
    const value = {
      fn: signal,
      cart: new Cart(),
      symbol: Symbol('id'),
      big: 10n,
      nan: NaN,
      date: new Date('2026-12-08T00:00:00.000Z'),
      error: new TypeError('bad'),
      map: new Map([['a', 1]]),
      set: new Set([1]),
      node: Object.assign(document.createElement('button'), {
        id: 'buy',
        className: 'primary large',
      }),
      promise: Promise.resolve(1),
      missing: undefined,
    };
    expect(() => clone(value)).toThrow();

    const serialized = serializeValue(value);
    expect(() => clone(serialized)).not.toThrow();
    expect(JSON.parse(JSON.stringify(serialized))).toEqual(serialized);
    const entries = Object.fromEntries(
      (serialized as unknown as { entries: [string, unknown][] }).entries,
    );
    expect(entries).toMatchObject({
      fn: { $t: 'function', name: 'signal' },
      cart: { $t: 'object', name: 'Cart', size: 2 },
      symbol: { $t: 'symbol', v: 'Symbol(id)' },
      big: { $t: 'bigint', v: '10' },
      nan: { $t: 'number', v: 'NaN' },
      date: { $t: 'date', v: '2026-12-08T00:00:00.000Z' },
      error: { $t: 'error', name: 'TypeError', message: 'bad' },
      map: { $t: 'map', entries: [['a', 1]], size: 1 },
      set: { $t: 'set', items: [1], size: 1 },
      node: { $t: 'node', v: '<button#buy.primary.large>' },
      promise: { $t: 'promise' },
      missing: { $t: 'undefined' },
    });
  });

  it('cuts cycles, depth, long collections and long strings', () => {
    const cyclic: Record<string, unknown> = { name: 'root' };
    cyclic['self'] = cyclic;
    expect(serializeValue(cyclic)).toMatchObject({
      entries: [
        ['name', 'root'],
        ['self', { $t: 'circular' }],
      ],
    });

    // A shared reference that is not a cycle is serialized twice.
    const shared = { x: 1 };
    expect(JSON.stringify(serializeValue([shared, shared]))).not.toContain(
      'circular',
    );

    const deep = { a: { b: { c: { d: 1 } } } };
    expect(
      JSON.stringify(serializeValue(deep, { depth: 2, items: 10, string: 10 })),
    ).toContain('"$t":"depth"');

    const long = serializeValue(
      Array.from({ length: 150 }, (_, index) => index),
    );
    expect(long).toMatchObject({ $t: 'array', length: 150 });
    expect((long as unknown as { items: unknown[] }).items).toHaveLength(100);

    expect(serializeValue('x'.repeat(3000))).toMatchObject({
      $t: 'string',
      length: 3000,
    });
  });

  it('reports a getter that throws instead of failing the whole value', () => {
    const value = {
      ok: 1,
      get broken(): number {
        throw new Error('not settled');
      },
    };
    expect(serializeValue(value)).toMatchObject({
      entries: [
        ['ok', 1],
        ['broken', { $t: 'unreadable', message: 'not settled' }],
      ],
    });
  });

  it('previews and formats a serialized value for the panel', () => {
    const value = serializeValue({
      items: [{ id: 1 }],
      total: 3,
      label: 'cart',
    });
    expect(previewValue(value)).toBe('{items: […], total: 3, label: "cart"}');
    expect(previewValue(serializeValue('x'.repeat(200)), 10)).toHaveLength(10);
    expect(formatValue(value)).toBe(
      [
        '{',
        '  items: [',
        '    {',
        '      id: 1',
        '    }',
        '  ],',
        '  total: 3,',
        '  label: "cart"',
        '}',
      ].join('\n'),
    );
  });
});
