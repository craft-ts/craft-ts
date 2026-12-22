// @vitest-environment jsdom
import { CraftTestBed } from './host/craft-test-bed';
import { craftWatch } from './host/craft-signal';
import { queryParams } from './query-params';
import { craftUse } from './craft-use';
import { provideCraftRouter } from './craft-router';
import { ɵinjectCraftRouterRuntime } from './craft-router-tokens';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseSearchParams,
  serializeSearchParams,
} from './host/craft-router-runtime';
import { withQueryParamsDefaults } from './query-params-defaults';
import { craftExpose } from './craft-primitive-gen';
import { queryParamCodec } from './query-param-codecs';
import { ɵinjectCraftHistory } from './craft-router-tokens';

// The state of queryParams and its parse exceptions both come from the URL, and are
// written from it one after the other. Effects run synchronously, so a reader of both
// (a page showing its filter and a banner about a bad one) was woken on a mixture: the
// previous page number next to the exception of the new URL.
describe('queryParams following the URL', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves the state and its parse exceptions together', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const router = ɵinjectCraftRouterRuntime()!;
      const filters = craftUse(
        queryParams('filters', {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: (value: string) => {
                  const page = Number(value);
                  if (Number.isNaN(page)) throw new Error('not a page');
                  return page;
                },
                encode: (value: number) => String(value),
              },
            },
          },
        }),
      );
      await router.navigateByUrl('/?page=2');
      const seen: string[] = [];
      const watch = craftWatch(() => {
        seen.push(
          `${craftUse(filters.page())}|${craftUse(filters.exceptions()).list.length}`,
        );
      });
      seen.length = 0;

      await router.navigateByUrl('/?page=oops');

      // The fallback page next to the one exception it comes from: never page 2 beside
      // the exception of a URL that is not page 2 any more.
      expect(seen).toEqual(['1|1']);
      watch.destroy();
    });
  });
});

it('round trips repeated keys and omits empty arrays', () => {
  const search = '?tag=a&tag=b%2Cc&page=2';
  const parsed = parseSearchParams(search);
  expect(parsed).toEqual({ tag: ['a', 'b,c'], page: '2' });
  expect(serializeSearchParams({ ...parsed, empty: [] })).toBe(search);
});

it('applies router defaults before definition and call overrides, then sorts keys', async () => {
  vi.useFakeTimers();
  try {
    window.history.replaceState(null, '', '/?other=1#top');
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter(
          [],
          withQueryParamsDefaults({
            history: 'push',
            queryParamsHandling: '',
            preserveFragment: false,
            limitUrlUpdates: { method: 'debounce', timeMs: 20 },
            processUrlSearchParams: (p) =>
              Object.fromEntries(Object.entries(p).sort()),
          }),
        ),
      ],
    });
    await CraftTestBed.runInCraftContext(async () => {
      const h = ɵinjectCraftHistory()!;
      const push = vi.spyOn(h, 'push');
      const replace = vi.spyOn(h, 'replace');
      const field = { codec: queryParamCodec.string(), fallbackValue: '' };
      const f = craftUse(
        queryParams(
          'filters',
          { state: { z: field, a: field }, history: 'replace' },
          function* ({ set }) {
            yield* craftExpose('set', set);
          },
        ),
      );
      f.set({ z: '1', a: '2' });
      await vi.advanceTimersByTimeAsync(19);
      expect(replace).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(replace).toHaveBeenCalledWith('/?a=2&z=1');
      f.set({ z: '3', a: '2' }, { replaceUrl: false });
      await vi.advanceTimersByTimeAsync(20);
      expect(push).toHaveBeenCalledWith('/?a=2&z=3');
    });
  } finally {
    vi.useRealTimers();
  }
});
