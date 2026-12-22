// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { queryParamCodec as c } from './query-param-codecs';
import { craftException, isCraftException } from './craft-exception';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { queryParams } from './query-params';
import { provideCraftRouter } from './craft-router';
const date = new Date(0);
for (const [codec, value, raw, bad] of [
  [c.string(), 'a', 'a', ['a']],
  [c.integer(), 2, '2', '2.1'],
  [c.float(), 2.5, '2.5', '2x'],
  [c.boolean(), false, 'false', '0'],
  [c.literal(['a', 'b']), 'a', 'a', 'c'],
  [c.numberLiteral([2, 3]), 2, '2', '4'],
  [c.isoDate(), date, '1970-01-01', '2023-02-29'],
  [c.isoDateTime(), date, date.toISOString(), 'oops'],
  [c.timestamp(), date, '0', 'invalid'],
  [c.index(), 0, '1', '0'],
  [c.arrayOf(c.integer()), [1, 2], '1,2', '1,x'],
  [c.nativeArrayOf(c.integer()), [1, 2], ['1', '2'], ['1', 'x']],
  [
    c.json((v) => {
      if (typeof v !== 'number') throw Error();
      return v;
    }),
    1,
    '1',
    'null',
  ],
  [
    c.json<number>({
      '~standard': {
        version: 1,
        validate: (v) =>
          typeof v === 'number' ? { value: v } : { issues: [] },
      },
    }),
    1,
    '1',
    'null',
  ],
] as const) {
  it(
    'round trips ' +
      JSON.stringify(raw) +
      ' and rejects ' +
      JSON.stringify(bad),
    () => {
      expect(codec.decode(raw as string | string[])).toEqual(value);
      expect(codec.encode(value as never)).toEqual(raw);
      expect(codec.decode(bad as string | string[])).toMatchObject({
        _tag: 'QueryParamDecodeError',
      });
    },
  );
}
it('compares dates by time in arrays', () =>
  expect(c.arrayOf(c.isoDate()).eq?.([date], [new Date(0)])).toBe(true));
it('handles malformed JSON', () =>
  expect(isCraftException(c.json((v) => v).decode('{'))).toBe(true));
it('reads repeated integers through queryParams', () => {
  window.history.replaceState(null, '', '/?tag=1&tag=2');
  CraftTestBed.configureTestingModule({ providers: [provideCraftRouter([])] });
  CraftTestBed.runInCraftContext(() => {
    const f = craftUse(
      queryParams('filters', {
        state: {
          tag: { codec: c.nativeArrayOf(c.integer()), fallbackValue: [] },
        },
      }),
    );
    expect(craftUse(f.tag())).toEqual([1, 2]);
  });
});

it('wraps validator exceptions in a query decode error', () => {
  const error = craftException({ _tag: 'InvalidFilter' }, {});
  expect(c.json(() => error).decode('{}')).toMatchObject({
    _tag: 'QueryParamDecodeError',
    payload: { error },
  });
});
