// @vitest-environment jsdom
import { queryParamsDebounce, queryParamsThrottle } from './query-params';
import { CraftTestBed } from './host/craft-test-bed';
import { queryParams } from './query-params';
import { signalSource } from './signal-source';
import { computedSource } from './computed-source';
import { craftService } from './craft-service';
import type { ExtractDeps } from './branded-component/branded-component';
import type { GetServiceDependencies } from './craft-service';
import {
  provideFnWrapObserver,
  provideFnWrapper,
  type FnWrapper,
} from './fn-wrapper';
import {
  injectQueryParamsMethodRuntimeContext,
  type QueryParamsMethodRuntimeContext,
} from './primitive-method-runtime-context';
import {
  providePrimitiveResourceRuntimeObserver,
  type PrimitiveResourceRuntimeContext,
} from './primitive-resource-runtime-context';
import { craftUse } from './craft-use';
import { provideCraftRouter } from './craft-router';
import {
  ɵinjectCraftHistory,
  ɵinjectCraftRouterRuntime,
} from './craft-router-tokens';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';
import { source$ } from './source$';
import { on$ } from './on$';
import { fromEventToSource$ } from './from-event-to-source$';

let queryParamsResourceObserver:
  | ((context: PrimitiveResourceRuntimeContext) => void)
  | undefined;
let queryParamsWrapObserver: (() => void) | undefined;
let queryParamsRuntimeContextObserver:
  | ((context: QueryParamsMethodRuntimeContext) => void)
  | undefined;

const queryParamsRuntimeContextWrapper: FnWrapper = function* (
  factory,
  thisArg,
  args,
) {
  const context = injectQueryParamsMethodRuntimeContext();
  if (context !== undefined) {
    queryParamsRuntimeContextObserver?.(context);
  }
  return yield* factory.apply(thisArg, args);
};

describe('queryParams', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/');
    queryParamsResourceObserver = undefined;
    queryParamsWrapObserver = undefined;
    queryParamsRuntimeContextObserver = undefined;
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftRouter([]),
        providePrimitiveResourceRuntimeObserver((context) => {
          queryParamsResourceObserver?.(context);
        }),
        provideFnWrapObserver(() => {
          queryParamsWrapObserver?.();
        }),
        provideFnWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          queryParamsRuntimeContextWrapper,
        ),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('explains how to use a callable definition that is not provided by a route', () => {
    const definition = queryParams('unlistedFilters', { state: {} });

    expect(() => craftUse(definition())).toThrow(
      'queryParams("unlistedFilters") has no route-provided state. List this definition in a route\'s queryParams: [...] or use yield* queryParams(...) directly.',
    );
  });

  it('should create a query params', () => {
    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams('myQueryParams', {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: unknown) => String(value),
              },
            },
            pageSize: {
              fallbackValue: 10,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: unknown) => String(value),
              },
            },
          },
        }),
      );
      expect(myQueryParams).toBeDefined();
    });
  });

  it('should create a query params and can expose state and basic methods (set, update, patch)', () => {
    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
              pageSize: {
                fallbackValue: 10,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
            },
          },
          function* ({ set, update, patch }) {
            yield* craftExpose('set', set);
            yield* craftExpose('update', update);
            yield* craftExpose('patch', patch);
          },
        ),
      );
      expectTypeOf(craftUse(myQueryParams())).toEqualTypeOf<{
        page: number;
        pageSize: number;
      }>();

      expect(craftUse(myQueryParams())).toEqual({
        page: 1,
        pageSize: 10,
      });

      expect(craftUse(myQueryParams.page())).toBe(1);
      expect(craftUse(myQueryParams.pageSize())).toBe(10);
      myQueryParams.set({
        page: 2,
        pageSize: 20,
      });
      expect(craftUse(myQueryParams.page())).toBe(2);
      expect(craftUse(myQueryParams.pageSize())).toBe(20);

      myQueryParams.update((current) => ({
        ...current,
        page: current.page + 1,
      }));
      expect(craftUse(myQueryParams.page())).toBe(3);

      myQueryParams.patch({
        pageSize: 50,
      });
      expect(craftUse(myQueryParams.pageSize())).toBe(50);
    });
  });

  it('exposes the queryParams resource context to runtime observers', () => {
    let resourceContext: PrimitiveResourceRuntimeContext | undefined;
    queryParamsResourceObserver = (context) => {
      resourceContext = context;
    };

    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams('myQueryParams', {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: unknown) => String(value),
              },
            },
            pageSize: {
              fallbackValue: 10,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: unknown) => String(value),
              },
            },
          },
        }),
      );

      expect(resourceContext?.kind).toBe('queryParams');
      expect(resourceContext?.grouped).toBe(false);
      resourceContext?.set({ page: 2, pageSize: 20 });
      expect(craftUse(myQueryParams())).toEqual({ page: 2, pageSize: 20 });
      resourceContext?.update((current) => ({
        ...(current as object),
        page: 3,
      }));
      expect(craftUse(myQueryParams.page())).toBe(3);
      resourceContext?.patch(() => ({ pageSize: 30 }));
      expect(craftUse(myQueryParams.pageSize())).toBe(30);
    });
  });

  it('exposes the queryParams runtime context to insertion method wrappers', () => {
    let observedContext: QueryParamsMethodRuntimeContext | undefined;
    let runtimeContext: QueryParamsMethodRuntimeContext | undefined;
    queryParamsWrapObserver = () => {
      observedContext =
        injectQueryParamsMethodRuntimeContext() ?? observedContext;
    };
    queryParamsRuntimeContextObserver = (context) => {
      runtimeContext = context;
    };
    // The wrapper reads the context: building that context must not run the
    // wrapper again (a provider resolving itself, logged by the injector).
    const consoleError = vi.spyOn(console, 'error');

    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
            },
          },
          function* ({ patch }) {
            yield* craftMethod('nextPage', () =>
              patch((current) => ({ page: current.page + 1 })),
            );
          },
        ),
      );

      expect(observedContext?.kind).toBe('queryParams');
      myQueryParams.nextPage();
      expect(runtimeContext?.kind).toBe('queryParams');
      expect(runtimeContext?.get()).toEqual({ page: 2 });
      runtimeContext?.patch(() => ({ page: 10 }));
      expect(craftUse(myQueryParams.page())).toBe(10);
    });
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('typing: tracks dependencies used by generator insertions', () => {
    const { PaginationRulesDeps } = craftService(
      { name: 'PaginationRulesDeps', providedIn: 'global' },
      function* () {
        yield* craftExpose('maxPage', () => 3);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: number) => String(value),
                },
              },
            },
          },
          function* ({ patch, state }) {
            const rules = yield* PaginationRulesDeps();

            yield* craftMethod('nextPage', () => {
              if (craftUse(state()).page >= rules.maxPage()) {
                return;
              }

              patch(({ page }) => ({
                page: page + 1,
              }));
            });
          },
        ),
      );

      expectTypeOf<ExtractDeps<typeof myQueryParams>>().toEqualTypeOf<{
        PaginationRulesDeps: GetServiceDependencies<typeof PaginationRulesDeps>;
      }>();
    });
  });

  it('should create a query params and  basic methods (set, update, patch) should not be exposed implicitly', () => {
    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams('myQueryParams', {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: unknown) => String(value),
              },
            },
            pageSize: {
              fallbackValue: 10,
              codec: {
                decode: (value: string) => parseInt(value, 10),
                encode: (value: unknown) => String(value),
              },
            },
          },
        }),
      );

      type t = keyof typeof myQueryParams;

      expectTypeOf<
        Extract<keyof typeof myQueryParams, 'set'>
      >().toEqualTypeOf<never>();
      //@ts-expect-error set should not be exposed implicitly
      expect(myQueryParams.set).toBeUndefined();
    });
  });

  it('should create a query params and methods', () => {
    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
              pageSize: {
                fallbackValue: 10,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
            },
          },
          function* ({ state, set }) {
            yield* craftMethod('goTo', function* (newPage: number) {
              const _state2 = yield* state();
              expectTypeOf(_state2).toEqualTypeOf<{
                page: number;
                pageSize: number;
              }>();
              const _state = yield* state();
              return yield* set({
                ..._state,
                page: newPage,
              });
            });
          },
        ),
      );
    });
  });

  it('should expose basic methods in insertions', () => {
    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
              pageSize: {
                fallbackValue: 10,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
            },
          },
          function* ({ state, set, update, patch, reset, config }) {
            expect(update).toBeDefined();
            expect(patch).toBeDefined();
            expect(reset).toBeDefined();
            expect(config).toBeDefined();
            yield* craftMethod('_setPage', (newPage: number) => {
              expectTypeOf(craftUse(state())).toEqualTypeOf<{
                page: number;
                pageSize: number;
              }>();
              set({
                ...craftUse(state()),
                page: newPage,
              });
            });
            yield* craftMethod('_updatePage', (inc: number) => {
              update((current) => ({
                ...current,
                page: current.page + inc,
              }));
            });
            yield* craftMethod('_patchPageSize', (newPageSize: number) => {
              patch({
                pageSize: newPageSize,
              });
            });
            yield* craftMethod('_reset', () => {
              reset();
            });
          },
        ),
      );
      myQueryParams._setPage(2);
      expect(craftUse(myQueryParams.page())).toBe(2);
      myQueryParams._updatePage(3);
      expect(craftUse(myQueryParams.page())).toBe(5);
      myQueryParams._patchPageSize(100);
      expect(craftUse(myQueryParams.pageSize())).toBe(100);
      myQueryParams._reset();
      expect(craftUse(myQueryParams())).toEqual({
        page: 1,
        pageSize: 10,
      });
    });
  });

  it('should accept options and not loosing insertions inference', () => {
    CraftTestBed.runInCraftContext(() => {
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
              pageSize: {
                fallbackValue: 10,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
            },
            queryParamsHandling: 'merge',
            onSameUrlNavigation: 'reload',
            replaceUrl: true,
            skipLocationChange: false,
          },
          function* ({ state, set, update, patch, reset, config }) {
            expect(update).toBeDefined();
            expect(patch).toBeDefined();
            expect(reset).toBeDefined();
            expect(config).toBeDefined();
            yield* craftMethod('_set', (newPage: number) => {
              expectTypeOf(craftUse(state())).toEqualTypeOf<{
                page: number;
                pageSize: number;
              }>();
              set({
                ...craftUse(state()),
                page: newPage,
              });
            });
            yield* craftMethod('_update', (inc: number) => {
              update((current) => ({
                ...current,
                page: current.page + inc,
              }));
            });
            yield* craftMethod('_patch', (newPageSize: number) => {
              patch({
                pageSize: newPageSize,
              });
            });
            yield* craftMethod('_reset', () => {
              reset();
            });
          },
        ),
      );
    });
  });

  it('should not expose methods bind to a source', () => {
    CraftTestBed.runInCraftContext(() => {
      const mySource$ = source$<number, 'mySource$'>('mySource$');
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
              pageSize: {
                fallbackValue: 10,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
            },
          },
          function* ({ state, set }) {
            yield* craftExpose(
              '_setPage',
              on$(mySource$, (newPage) => {
                expectTypeOf(craftUse(state())).toEqualTypeOf<{
                  page: number;
                  pageSize: number;
                }>();
                set({
                  ...craftUse(state()),
                  page: newPage,
                });
              }),
            );
          },
        ),
      );
      //@ts-expect-error _setPage is bind to a source, so it should not be exposed
      expectTypeOf(myQueryParams._setPage).toEqualTypeOf<never>();
    });
  });

  it('should remove query params from URL when reset to fallback values', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()!,
      );
      const myQueryParams = craftUse(
        queryParams(
          'myQueryParams',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
              pageSize: {
                fallbackValue: 10,
                codec: {
                  decode: (value: string) => parseInt(value, 10),
                  encode: (value: unknown) => String(value),
                },
              },
            },
          },
          function* ({ set, reset }) {
            yield* craftExpose('set', set);
            yield* craftExpose('reset', reset);
          },
        ),
      );

      // Set non-fallback values
      myQueryParams.set({
        page: 5,
        pageSize: 50,
      });

      // Wait for navigation to complete
      await vi.runAllTimersAsync();

      // Verify params are in URL
      expect(router.url).toContain('page=5');
      expect(router.url).toContain('pageSize=50');

      // Reset to fallback values
      myQueryParams.reset();

      // Wait for navigation to complete
      await vi.runAllTimersAsync();

      // Verify params are removed from URL (no query params)
      expect(router.url).not.toContain('page=');
      expect(router.url).not.toContain('pageSize=');
      expect(router.url).not.toContain('?');

      // But state should still have fallback values
      expect(craftUse(myQueryParams.page())).toBe(1);
      expect(craftUse(myQueryParams.pageSize())).toBe(10);
    });
  });
});

describe('queryParams codecs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/');
    CraftTestBed.configureTestingModule({
      providers: [provideCraftRouter([])],
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('decodes and encodes values through a synchronous codec', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()!,
      );
      const filters = craftUse(
        queryParams(
          'filters',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => Number(value),
                  encode: (value: number) => String(value),
                },
              },
            },
          },
          function* ({ set }) {
            yield* craftExpose('set', set);
          },
        ),
      );

      expectTypeOf(craftUse(filters.page())).toEqualTypeOf<number>();

      await router.navigateByUrl('/?page=4');
      expect(craftUse(filters.page())).toBe(4);

      filters.set({ page: 5 });
      await vi.runAllTimersAsync();
      expect(router.url).toContain('page=5');
    });
  });

  it('accepts synchronous decode and encode adapters', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()!,
      );
      const filters = craftUse(
        queryParams(
          'filters',
          {
            state: {
              search: {
                fallbackValue: '',
                codec: {
                  decode: (value: string) => value,
                  encode: (value: string) => value,
                },
              },
            },
          },
          function* ({ set }) {
            yield* craftExpose('set', set);
          },
        ),
      );

      await router.navigateByUrl('/?search=craft');
      expect(craftUse(filters.search())).toBe('craft');
      filters.set({ search: 'typed' });
      await vi.runAllTimersAsync();
      expect(router.url).toContain('search=typed');
    });
  });

  it('merges with the other params of the URL, and drops its own once back to the fallback', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()!,
      );
      const filters = craftUse(
        queryParams(
          'filters',
          {
            state: {
              text: {
                fallbackValue: '',
                codec: {
                  decode: (value: string) => value,
                  encode: (value: string) => value,
                },
              },
            },
            queryParamsHandling: 'merge',
          },
          function* ({ set }) {
            yield* craftExpose('set', set);
          },
        ),
      );

      await router.navigateByUrl('/?view=visual');
      filters.set({ text: 'profile' });
      await vi.runAllTimersAsync();
      expect(router.url).toBe('/?view=visual&text=profile');

      filters.set({ text: '' });
      await vi.runAllTimersAsync();
      expect(router.url).toBe('/?view=visual');
    });
  });

  it('skipLocationChange updates url without changing the address bar', async () => {
    await CraftTestBed.runInCraftContext(async () => {
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()!,
      );
      const history = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftHistory()!,
      );
      const filters = craftUse(
        queryParams(
          'filters',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => Number(value),
                  encode: (value: number) => String(value),
                },
              },
            },
          },
          function* ({ set }) {
            yield* craftExpose('set', set);
          },
        ),
      );

      filters.set({ page: 2 }, { skipLocationChange: true });
      await vi.runAllTimersAsync();

      expect(craftUse(filters.page())).toBe(2);
      expect(router.url).toContain('page=2');
      expect(history.get().search).toContain('page=2');
      expect(window.location.search).toBe('');
    });
  });

  it('falls back and exposes native codec decode errors', async () => {
    const nativeError = new Error('invalid page');

    await CraftTestBed.runInCraftContext(async () => {
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()!,
      );
      const filters = craftUse(
        queryParams('filters', {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: () => {
                  throw nativeError;
                },
                encode: (value: number) => String(value),
              },
            },
          },
        }),
      );

      await router.navigateByUrl('/?page=invalid');

      expect(craftUse(filters.page())).toBe(1);
      expect(craftUse(filters.exceptions()).parse.page?._tag).toBe(
        'QueryParamDecodeError',
      );
      expect(craftUse(filters.exceptions()).parse.page?.payload).toEqual({
        key: 'page',
        value: 'invalid',
        error: nativeError,
      });
    });
  });

  it('throws a QueryParamEncodeError before navigation', () => {
    CraftTestBed.runInCraftContext(() => {
      const router = CraftTestBed.runInCraftContext(
        () => ɵinjectCraftRouterRuntime()!,
      );
      const navigate = vi.spyOn(
        CraftTestBed.runInCraftContext(() => ɵinjectCraftHistory()!),
        'replace',
      );
      const filters = craftUse(
        queryParams(
          'filters',
          {
            state: {
              page: {
                fallbackValue: 1,
                codec: {
                  decode: (value: string) => Number(value),
                  encode: () => {
                    throw new Error('cannot encode');
                  },
                },
              },
            },
          },
          function* ({ set }) {
            yield* craftExpose('set', set);
          },
        ),
      );

      expect(() => filters.set({ page: 2 })).toThrowError();
      expect(navigate).not.toHaveBeenCalled();
      expect(craftUse(filters.page())).toBe(1);
    });
  });

  describe('queryParams only governs its own keys by default', () => {
    const text = {
      fallbackValue: '',
      codec: {
        decode: (value: string) => value,
        encode: (value: string) => value,
      },
    };

    it('replaces by default and supports explicit push', async () =>
      CraftTestBed.runInCraftContext(async () => {
        const h = ɵinjectCraftHistory()!;
        const push = vi.spyOn(h, 'push');
        const replace = vi.spyOn(h, 'replace');
        const f = craftUse(
          queryParams('filters', { state: { text } }, function* ({ set }) {
            yield* craftExpose('set', set);
          }),
        );
        f.set({ text: 'a' });
        await vi.runAllTimersAsync();
        expect(replace).toHaveBeenCalled();
        f.set({ text: 'b' }, { history: 'push' });
        await vi.runAllTimersAsync();
        f.set({ text: 'c' }, { replaceUrl: false });
        await vi.runAllTimersAsync();
        expect(push).toHaveBeenCalledTimes(2);
      }));
    it('omits equivalent arrays', async () =>
      CraftTestBed.runInCraftContext(async () => {
        const r = ɵinjectCraftRouterRuntime()!;
        const f = craftUse(
          queryParams(
            'filters',
            {
              state: {
                tags: {
                  fallbackValue: ['a'],
                  codec: {
                    decode: (s: string) => s.split(','),
                    encode: (v: string[]) => v.join(','),
                    eq: (a: string[], b: string[]) => a.join() === b.join(),
                  },
                },
              },
            },
            function* ({ set }) {
              yield* craftExpose('set', set);
            },
          ),
        );
        f.set({ tags: ['a'] });
        await vi.runAllTimersAsync();
        expect(r.url).toBe('/');
      }));
    it('debounces local edits and throttles per call', async () =>
      CraftTestBed.runInCraftContext(async () => {
        const r = ɵinjectCraftRouterRuntime()!;
        const f = craftUse(
          queryParams(
            'filters',
            { state: { text }, limitUrlUpdates: queryParamsDebounce(100) },
            function* ({ set }) {
              yield* craftExpose('set', set);
            },
          ),
        );
        f.set({ text: 'a' });
        await vi.advanceTimersByTimeAsync(60);
        f.set({ text: 'b' });
        expect(craftUse(f.text())).toBe('b');
        await vi.advanceTimersByTimeAsync(99);
        expect(r.url).toBe('/');
        await vi.advanceTimersByTimeAsync(1);
        expect(r.url).toBe('/?text=b');
        await vi.advanceTimersByTimeAsync(100);
        for (const value of ['c', 'd', 'e'])
          f.set({ text: value }, { limitUrlUpdates: queryParamsThrottle(50) });
        expect(r.url).toBe('/?text=c');
        await vi.advanceTimersByTimeAsync(50);
        expect(r.url).toBe('/?text=e');
      }));
    it('does not erase the params of another queryParams on the same route', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        const router = CraftTestBed.runInCraftContext(
          () => ɵinjectCraftRouterRuntime()!,
        );
        const search = craftUse(
          queryParams('search', { state: { q: text } }, function* ({ set }) {
            yield* craftExpose('set', set);
          }),
        );
        const view = craftUse(
          queryParams('view', { state: { tab: text } }, function* ({ set }) {
            yield* craftExpose('set', set);
          }),
        );

        search.set({ q: 'craft' });
        await vi.runAllTimersAsync();
        view.set({ tab: 'visual' });
        await vi.runAllTimersAsync();
        expect(router.url).toBe('/?q=craft&tab=visual');

        search.set({ q: '' });
        await vi.runAllTimersAsync();
        expect(router.url).toBe('/?tab=visual');
      });
    });

    it('drops its own key once back to the fallback and keeps unknown params', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        const router = CraftTestBed.runInCraftContext(
          () => ɵinjectCraftRouterRuntime()!,
        );
        const filters = craftUse(
          queryParams('filters', { state: { text } }, function* ({ set }) {
            yield* craftExpose('set', set);
          }),
        );

        await router.navigateByUrl('/?view=visual');
        filters.set({ text: 'profile' });
        await vi.runAllTimersAsync();
        expect(router.url).toBe('/?view=visual&text=profile');
        filters.set({ text: '' });
        await vi.runAllTimersAsync();
        expect(router.url).toBe('/?view=visual');
      });
    });

    it("replaces the whole query string with queryParamsHandling: ''", async () => {
      await CraftTestBed.runInCraftContext(async () => {
        const router = CraftTestBed.runInCraftContext(
          () => ɵinjectCraftRouterRuntime()!,
        );
        const filters = craftUse(
          queryParams(
            'filters',
            { state: { text }, queryParamsHandling: '' },
            function* ({ set }) {
              yield* craftExpose('set', set);
            },
          ),
        );

        await router.navigateByUrl('/?view=visual');
        filters.set({ text: 'profile' });
        await vi.runAllTimersAsync();
        expect(router.url).toBe('/?text=profile');
      });
    });

    it("replaces the whole query string with a per-call queryParamsHandling: ''", async () => {
      await CraftTestBed.runInCraftContext(async () => {
        const router = CraftTestBed.runInCraftContext(
          () => ɵinjectCraftRouterRuntime()!,
        );
        const filters = craftUse(
          queryParams('filters', { state: { text } }, function* ({ set }) {
            yield* craftExpose('set', set);
          }),
        );

        await router.navigateByUrl('/?view=visual');
        filters.set({ text: 'profile' }, { queryParamsHandling: '' });
        await vi.runAllTimersAsync();
        expect(router.url).toBe('/?text=profile');
      });
    });

    it('keeps the other params when navigating back', async () => {
      await CraftTestBed.runInCraftContext(async () => {
        const router = CraftTestBed.runInCraftContext(
          () => ɵinjectCraftRouterRuntime()!,
        );
        const history = CraftTestBed.runInCraftContext(
          () => ɵinjectCraftHistory()!,
        );
        const search = craftUse(
          queryParams('search', { state: { q: text } }, function* ({ set }) {
            yield* craftExpose('set', set);
          }),
        );
        const view = craftUse(
          queryParams('view', { state: { tab: text } }, function* ({ set }) {
            yield* craftExpose('set', set);
          }),
        );

        search.set({ q: 'craft' });
        await vi.runAllTimersAsync();
        view.set({ tab: 'visual' }, { history: 'push' });
        await vi.runAllTimersAsync();
        expect(router.url).toBe('/?q=craft&tab=visual');

        window.history.back();
        await vi.runAllTimersAsync();
        expect(history.get().search).toBe('?q=craft');
        expect(craftUse(search.q())).toBe('craft');
        expect(craftUse(view.tab())).toBe('');
      });
    });
  });

  describe('an explicitly exposed source keeps the shape its type gives', () => {
    it('exposes a yielded source$ as the source itself, with emit', () => {
      CraftTestBed.runInCraftContext(() => {
        const pings: number[] = [];
        const params = craftUse(
          queryParams('params', { state: {} }, function* () {
            const ping$ = yield* source$<number, 'ping'>('ping');
            yield* on$(ping$, (value) => {
              pings.push(value);
            });
          }),
        );

        expectTypeOf(params.ping).toHaveProperty('emit');
        expectTypeOf(params.ping).toHaveProperty('subscribe');
        craftUse(params.ping.emit(5));
        expect(pings).toEqual([5]);
        const seen: number[] = [];
        params.ping.subscribe((value) => seen.push(value));
        params.ping.emit(6);
        expect(seen).toEqual([6]);
        expect(pings).toEqual([5, 6]);
      });
    });

    it('exposes a yielded fromEventToSource$ as a readonly source with dispose', () => {
      CraftTestBed.runInCraftContext(() => {
        const target = new EventTarget();
        const params = craftUse(
          queryParams('params', { state: {} }, function* () {
            yield* fromEventToSource$<Event, 'tick'>(target, 'tick');
          }),
        );

        expectTypeOf(params.tick.dispose).toEqualTypeOf<() => void>();
        expectTypeOf(params.tick).not.toHaveProperty('emit');
        const seen: string[] = [];
        params.tick.subscribe((event) => seen.push(event.type));
        target.dispatchEvent(new Event('tick'));
        params.tick.dispose();
        target.dispatchEvent(new Event('tick'));
        expect(seen).toEqual(['tick']);
      });
    });

    it('still hides a derived source reader given to craftExpose', () => {
      CraftTestBed.runInCraftContext(() => {
        const trigger = signalSource<number>('trigger');
        const params = craftUse(
          queryParams('params', { state: {} }, function* () {
            yield* craftExpose(
              'follow',
              computedSource(trigger, () => {
                // derived reader only
              }),
            );
          }),
        );

        expectTypeOf(params).not.toHaveProperty('follow');
        expect(Object.keys(params)).not.toContain('follow');
      });
    });
  });
});
