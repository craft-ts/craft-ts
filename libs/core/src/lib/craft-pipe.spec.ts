// @vitest-environment jsdom
import { computed, Signal, signal } from './host/craft-compat';
import type { ExtractDeps } from './branded-component/branded-component';
import { craftException, CraftExceptionResult } from './craft-exception';
import { craftService, type CraftServiceProvider } from './craft-service';
import { provideFnWrapObserver, provideFnWrapper } from './fn-wrapper';
import { craftUnique } from './craft-unique';
import { insertQueryCache } from './insert-query-cache';
import { insertPaginationPlaceholderData } from './insert-pagination-placeholder-data';
import { insertReactOnMutation } from './insert-react-on-mutation';
import { insertSelect } from './insert-select';
import { mutation } from './mutation';
import { craftPipe } from './craft-pipe';
import type { YieldableInsertionWrite } from './query.core';
import { query } from './query';
import { state } from './state';
import { craftUse } from './craft-use';
import {
  LocalStoragePersister,
  provideLocalStoragePersister,
  provideSessionStoragePersister,
  provideStoragePersister,
} from './storage-persister.service';
import {
  flushCraftTest,
  setupCraftServiceTest,
} from './setup-craft-service-test';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';
import { craftComputed } from './craft-computed';

const { PipeSpecHost } = craftService(
  { name: 'PipeSpecHost', providedIn: 'global' },
  function* () {
    // Nothing to expose.
  },
);

const runInCraftContext = <T>(
  fn: () => T,
  extraProviders: CraftServiceProvider[] = [],
): T => {
  const { injector } = setupCraftServiceTest(
    PipeSpecHost,
    {},
    {
      providers: [
        provideLocalStoragePersister(),
        provideSessionStoragePersister(),
        provideStoragePersister(function* () {
          return yield* LocalStoragePersister();
        }),
        ...extraProviders,
      ],
    },
  );
  lastInjector = injector;
  return injector.run(fn);
};
let lastInjector: ReturnType<typeof setupCraftServiceTest>['injector'];
const flushHost = () => flushCraftTest(lastInjector);

type User = {
  id: string;
  name: string;
  email: string;
};

describe('craftPipe with state', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('merges outputs on the state ref, identically to the direct form', async () => {
    await runInCraftContext(async () => {
      const origin = signal(5);
      const myState = craftUse(
        state(
          'myState',
          computed(() => origin() * 2),
          function* (context) {
            yield* craftPipe(
              context,
              function* ({ update, set }) {
                yield* craftMethod('increment', () =>
                  update((current) => current + 1),
                );
                yield* craftMethod('reset', () => set(0));
              },
              function* ({ state: stateSignal }) {
                yield* craftComputed(
                  'isOdd',
                  () => craftUse(stateSignal()) % 2 === 1,
                );
              },
            );
          },
        ),
      );

      expectTypeOf(myState.increment).toBeFunction();
      expectTypeOf(myState.reset).toBeFunction();
      expectTypeOf(myState.isOdd).toMatchTypeOf<Signal<boolean>>();
      expect(craftUse(myState())).toBe(10);
      expect(craftUse(myState.isOdd())).toBe(false);
      craftUse(myState.increment());
      expect(craftUse(myState())).toBe(11);
      expect(craftUse(myState.isOdd())).toBe(true);
      craftUse(myState.reset());
      expect(craftUse(myState())).toBe(0);
    });
  });

  it('runs members left to right and threads previous outputs through context.insertions', async () => {
    await runInCraftContext(async () => {
      const executionOrder: string[] = [];
      const myState = craftUse(
        state('myState', 0, function* (context) {
          yield* craftPipe(
            context,
            function* () {
              executionOrder.push('first');
              yield* craftExpose(
                'a',
                computed(() => 1),
              );
              yield* craftMethod('shared', () => 'first');
            },
            function* ({ insertions }) {
              executionOrder.push('second');
              expectTypeOf(insertions.a).toEqualTypeOf<Signal<number>>();
              yield* craftExpose(
                'b',
                computed(() => insertions.a() + 1),
              );
              yield* craftMethod('shared', () => 'second');
            },
          );
        }),
      );

      expect(executionOrder).toEqual(['first', 'second']);
      expect(craftUse(myState.a())).toBe(1);
      expect(craftUse(myState.b())).toBe(2);
      // outputs merge left to right: the last member wins on conflicts
      expect(craftUse(myState.shared())).toBe('second');
    });
  });

  it('types a name exposed by several members as the union of their values, the rightmost winning at runtime', async () => {
    const { PipeOverriddenDep } = craftService(
      { name: 'PipeOverriddenDep', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', (): number => 1);
      },
    );
    await runInCraftContext(async () => {
      const ref = craftUse(
        state('overridden', 0, function* (context) {
          yield* craftPipe(
            context,
            function* () {
              // The overridden exposure goes at runtime, its dependency stays.
              yield* PipeOverriddenDep();
              yield* craftExpose('tag', 'first' as const);
              yield* craftExpose('kept', 'kept' as const);
            },
            function* ({ insertions }) {
              expectTypeOf(insertions.tag).toEqualTypeOf<'first'>();
              yield* craftExpose('tag', 2 as const);
            },
            function* ({ insertions }) {
              // A union, never `never` (no intersection of the two refs).
              expectTypeOf(insertions.tag).toEqualTypeOf<'first' | 2>();
              expect(insertions.tag).toBe(2);
              yield* craftExpose('third', true);
            },
          );
        }),
      );

      expect(ref.tag).toBe(2);
      expectTypeOf(ref.tag).toEqualTypeOf<'first' | 2>();
      expectTypeOf(ref.kept).toEqualTypeOf<'kept'>();
      expectTypeOf(ref.third).toEqualTypeOf<boolean>();
      expect(ref.kept).toBe('kept');
      expectTypeOf<
        keyof ExtractDeps<typeof ref>
      >().toEqualTypeOf<'PipeOverriddenDep'>();
    });
  });

  it('does not narrow a name to a member that may not expose it (conditional override)', async () => {
    await runInCraftContext(async () => {
      const build = (override: boolean) =>
        craftUse(
          state('conditional', 0, function* (context) {
            yield* craftPipe(
              context,
              function* () {
                yield* craftExpose('tag', 'fallback' as const);
              },
              function* () {
                if (override) {
                  yield* craftExpose('tag', 2 as const);
                }
              },
            );
          }),
        );

      const kept = build(false);
      expect(kept.tag).toBe('fallback');
      expectTypeOf(kept.tag).toEqualTypeOf<'fallback' | 2>();
      // @ts-expect-error the override may not run: `tag` is not provably 2
      const tag: 2 = kept.tag;
      expect(tag).toBe('fallback');
      expect(build(true).tag).toBe(2);
    });
  });

  it("merges an inner pipe member's name with the context's insertions as a union, not never", async () => {
    await runInCraftContext(async () => {
      const ref = craftUse(
        state('outerConflict', 0, function* (context) {
          yield* craftPipe(
            context,
            function* () {
              yield* craftExpose('tag', 'outer' as const);
            },
            function* (innerContext) {
              yield* craftPipe(
                innerContext,
                function* ({ insertions }) {
                  expect(insertions.tag).toBe('outer');
                  yield* craftExpose('tag', 2 as const);
                },
                function* ({ insertions }) {
                  // context's `tag` & member's `tag` would be `never`
                  expectTypeOf(insertions.tag).toEqualTypeOf<'outer' | 2>();
                  expect(insertions.tag).toBe(2);
                  yield* craftExpose('seen', insertions.tag);
                },
              );
            },
          );
        }),
      );

      expect(ref.seen).toBe(2);
      expectTypeOf(ref.seen).toEqualTypeOf<'outer' | 2>();
    });
  });

  it('supports insertSelect as a member', async () => {
    await runInCraftContext(async () => {
      const counter = craftUse(
        state(
          'counter',
          { value: 0, nestedValue: 'hello' },
          function* (context) {
            yield* craftPipe(
              context,
              insertSelect('value', function* ({ state: st, update }) {
                yield* craftMethod('increment', () => update((c) => c + 1));
                yield* craftComputed('isOdd', () => craftUse(st()) % 2 === 1);
              }),
              insertSelect('nestedValue', function* ({ state: st }) {
                yield* craftComputed(
                  'totalLength',
                  () => craftUse(st()).length,
                );
              }),
            );
          },
        ),
      );

      expectTypeOf(counter.selectValue().increment).toBeFunction();
      expect(craftUse(counter.selectValue().isOdd())).toBe(false);
      craftUse(counter.selectValue().increment());
      flushHost();
      expect(craftUse(counter()).value).toBe(1);
      expect(craftUse(counter.selectValue().isOdd())).toBe(true);
      expect(craftUse(counter.selectNestedValue().totalLength())).toBe(5);
    });
  });

  it('supports a pipe INSIDE insertSelect (each level re-passes its context)', async () => {
    await runInCraftContext(async () => {
      const board = craftUse(
        state(
          'board',
          { cell: { style: { color: 'white', paintCount: 0 } } },
          function* (context) {
            yield* craftPipe(
              context,
              insertSelect('cell', function* (cellContext) {
                yield* craftPipe(
                  cellContext,
                  function* ({ state: st }) {
                    yield* craftMethod(
                      'styleColor',
                      () => craftUse(st()).style.color,
                    );
                  },
                  insertSelect('style', function* ({ update }) {
                    yield* craftMethod('paint', () =>
                      update((s) => ({
                        ...s,
                        color: 'black',
                        paintCount: s.paintCount + 1,
                      })),
                    );
                  }),
                );
              }),
              function* ({ state: st }) {
                yield* craftMethod(
                  'paintCount',
                  () => craftUse(st()).cell.style.paintCount,
                );
              },
            );
          },
        ),
      );

      expectTypeOf(board.selectCell().selectStyle().paint).toBeFunction();
      expect(craftUse(board.selectCell().styleColor())).toBe('white');
      craftUse(board.selectCell().selectStyle().paint());
      expect(craftUse(board()).cell.style.color).toBe('black');
      expect(craftUse(board()).cell.style.paintCount).toBe(1);
      expect(craftUse(board.paintCount())).toBe(1);
      expect(craftUse(board.selectCell().styleColor())).toBe('black');
    });
  });

  it('resolves generator members and tracks their dependencies (types + runtime)', async () => {
    const { PipeCounterReader } = craftService(
      { name: 'PipeCounterReader', providedIn: 'global' },
      function* () {
        yield* craftExpose('read', (): number => 2);
      },
    );
    const { PipeCounterStep } = craftService(
      { name: 'PipeCounterStep', providedIn: 'global' },
      function* () {
        yield* craftExpose('step', (): number => 3);
      },
    );

    await runInCraftContext(async () => {
      const myState = craftUse(
        state(
          'myState',
          function* () {
            const counter = yield* PipeCounterReader(undefined, ({ read }) => ({
              read,
            }));
            return counter.read();
          },
          function* (context) {
            yield* craftPipe(
              context,
              function* ({ update }) {
                const counterStep = yield* PipeCounterStep();
                yield* craftMethod('increment', () =>
                  update((current) => current + counterStep.step()),
                );
              },
              function* ({ state: stateSignal }) {
                yield* craftComputed(
                  'doubled',
                  () => craftUse(stateSignal()) * 2,
                );
              },
            );
          },
        ),
      );

      expect(craftUse(myState())).toBe(2);
      craftUse(myState.increment());
      expect(craftUse(myState())).toBe(5);
      expect(craftUse(myState.doubled())).toBe(10);

      expectTypeOf<ExtractDeps<typeof myState>>().toEqualTypeOf<{
        PipeCounterReader: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
          derivedPropertiesUsed: {
            read: () => number;
          };
          derivedPropertiesExposed: {
            read: () => number;
          };
        };
        PipeCounterStep: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
        };
      }>();
    });
  });
});

describe('craftPipe with query', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('exposes all piped insertion outputs on the store', async () => {
    const { QueryPipeStore } = craftService(
      { name: 'QueryPipeStore', providedIn: 'global' },
      function* () {
        yield* query(
          'user',
          {
            params: () => '5',
            loader: async ({ params }) => {
              return {
                id: params,
                name: 'John Doe',
                email: 'test@a.com',
              } satisfies User;
            },
          },
          function* (context) {
            yield* craftPipe(
              context,
              // insert 1
              function* () {
                yield* craftExpose('pagination', {
                  page: 1,
                });
              },
              // insert 2
              function* ({ insertions: inserts }) {
                expectTypeOf(inserts).toEqualTypeOf<{
                  pagination: {
                    page: number;
                  };
                }>();
                yield* craftExpose('someOtherInfo', true as boolean);
              },
            );
          },
        );
      },
    );
    await runInCraftContext(async () => {
      const store = craftUse(QueryPipeStore());
      // insert 1
      expectTypeOf(store.user.pagination).toEqualTypeOf<{
        page: number;
      }>();
      expect(store.user.pagination).toBeDefined();

      // insert 2
      expectTypeOf(store.user.someOtherInfo).toEqualTypeOf<boolean>();
      expect(store.user.someOtherInfo).toBeDefined();
    });
  });

  it('accepts seven members, all outputs appear in the store', async () => {
    const { QueryPipeSevenStore } = craftService(
      { name: 'QueryPipeSevenStore', providedIn: 'global' },
      function* () {
        yield* query(
          'user',
          {
            params: () => '5',
            loader: async ({ params }) => {
              return {
                id: params,
                name: 'John Doe',
                email: 'test@a.com',
              } satisfies User;
            },
          },
          function* (context) {
            yield* craftPipe(
              context,
              function* () {
                yield* craftExpose('ext1', 1 as number);
              },
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext2', inserts.ext1 + 1);
              },
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext3', inserts.ext2 + 1);
              },
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext4', inserts.ext3 + 1);
              },
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext5', inserts.ext4 + 1);
              },
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext6', inserts.ext5 + 1);
              },
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext7', inserts.ext6 + 1);
              },
            );
          },
        );
      },
    );
    await runInCraftContext(async () => {
      const store = craftUse(QueryPipeSevenStore());
      expectTypeOf(store.user.ext1).toEqualTypeOf<number>();
      expectTypeOf(store.user.ext7).toEqualTypeOf<number>();
      expect(store.user.ext1).toBe(1);
      expect(store.user.ext2).toBe(2);
      expect(store.user.ext3).toBe(3);
      expect(store.user.ext4).toBe(4);
      expect(store.user.ext5).toBe(5);
      expect(store.user.ext6).toBe(6);
      expect(store.user.ext7).toBe(7);
    });
  });

  it('typing: keeps the Exceptions inference anchor through the pipe (no collapse)', async () => {
    await runInCraftContext(async () => {
      const shouldFail = signal(true);

      const del = craftUse(
        mutation('del', {
          method: (id: string) => id,
          identifier: (id) => id,
          loader: async ({ params }) =>
            ({ id: params, name: 'x', email: 'x@x.x' }) satisfies User,
        }),
      );

      const q = craftUse(
        query(
          'q',
          {
            params: () =>
              shouldFail()
                ? craftException(
                    { _tag: 'INVALID_PAGE' },
                    { reason: 'missing' as const },
                  )
                : { page: 1 },
            identifier: (p) => `${p.page}`,
            loader: async () => [] as User[],
          },
          function* (context) {
            yield* craftPipe(
              context,
              insertQueryCache(
                craftUnique({
                  storeName: 'probe',
                  key: 'probe',
                }),
              ),
              insertPaginationPlaceholderData({ initialValue: [] as User[] }),
              insertReactOnMutation(del, {
                filter: ({ mutationIdentifier, queryResource }) =>
                  !!queryResource
                    .value()
                    ?.some((item) => item.id === mutationIdentifier),
              }),
              insertReactOnMutation(del, {
                filter: ({ queryResource }) =>
                  queryResource.value()?.length === 0,
                reload: { onMutationResolved: true },
              }),
            );
          },
        ),
      );

      // higher-order insertion outputs survive the pipe and land on the ref
      expectTypeOf(craftUse(q.currentPageData())).toEqualTypeOf<User[]>();
      expectTypeOf(craftUse(q.isPlaceHolderData())).toEqualTypeOf<boolean>();

      // the Exceptions anchor is preserved: the params exception keeps its
      // literal code (a collapse would degrade it to never / a broad type)
      type ParamsException = NonNullable<
        ReturnType<typeof q.exceptions>['params']
      >;
      expectTypeOf<ParamsException['_tag']>().toEqualTypeOf<'INVALID_PAGE'>();
      expectTypeOf<ParamsException>().toEqualTypeOf<
        CraftExceptionResult<
          { _tag: 'INVALID_PAGE'; scope: 'params' },
          { reason: 'missing' }
        >
      >();
    });
  });

  it('typing: tracks generator dependencies of piped members', async () => {
    const { PipeUserIdService } = craftService(
      { name: 'PipeUserIdService', providedIn: 'global' },
      function* () {
        yield* craftExpose('read', (): string => 'user-1');
      },
    );
    const { PipeQueryTools } = craftService(
      { name: 'PipeQueryTools', providedIn: 'global' },
      function* () {
        yield* craftExpose('prefix', (): string => 'user');
      },
    );
    const { PipeQueryTools2 } = craftService(
      { name: 'PipeQueryTools2', providedIn: 'global' },
      function* () {
        yield* craftExpose('suffix', (): string => 'details');
      },
    );

    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: function* () {
              const userIdService = yield* PipeUserIdService();
              return userIdService.read();
            },
            loader: async ({ params }) =>
              ({
                id: params,
                name: 'John Doe',
                email: 'john@doe.com',
              }) satisfies User,
          },
          function* (context) {
            yield* craftPipe(
              context,
              function* () {
                const queryTools = yield* PipeQueryTools();
                yield* craftExpose(
                  'queryKey',
                  `${queryTools.prefix()}:details` as string,
                );
              },
              function* () {
                const queryTools2 = yield* PipeQueryTools2();
                yield* craftExpose('querySuffix', queryTools2.suffix());
              },
            );
          },
        ),
      );

      expectTypeOf(queryRef.queryKey).toEqualTypeOf<string>();
      expectTypeOf(queryRef.querySuffix).toEqualTypeOf<string>();
      // yields of ALL piped members are tracked (union), alongside config deps
      expectTypeOf<ExtractDeps<typeof queryRef>>().toEqualTypeOf<{
        PipeUserIdService: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
        };
        PipeQueryTools: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
        };
        PipeQueryTools2: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
        };
      }>();
    });
  });

  it('craftPipe works with mutation too (universal pipe)', async () => {
    await runInCraftContext(async () => {
      const save = craftUse(
        mutation(
          'save',
          {
            method: (user: User) => user,
            loader: async ({ params }) => params,
          },
          function* (context) {
            yield* craftPipe(
              context,
              function* () {
                yield* craftExpose('label', 'save-user' as string);
              },
              function* ({ insertions }) {
                yield* craftExpose('labelLength', insertions.label.length);
              },
            );
          },
        ),
      );

      expectTypeOf(save.label).toEqualTypeOf<string>();
      expectTypeOf(save.labelLength).toEqualTypeOf<number>();
      expect(save.label).toBe('save-user');
      expect(save.labelLength).toBe('save-user'.length);
    });
  });
});

describe('craftPipe — fn-wrapper interaction', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('each member factory is individually wrapped (per-member observability)', () => {
    const m1 = function* ({
      update,
    }: {
      update: YieldableInsertionWrite<[fn: (c: number) => number], number>;
    }) {
      yield* craftMethod('increment', () => update((c) => c + 1));
    };
    const m2 = function* ({ state: st }: { state: Signal<number> }) {
      yield* craftComputed('isOdd', () => st() % 2 === 1);
    };
    const wrappedFactories: string[] = [];
    runInCraftContext(
      () =>
        craftUse(
          state('counter', 0, function* (context) {
            yield* craftPipe(context, m1, m2);
          }),
        ),
      [
        provideFnWrapObserver((factory) => {
          wrappedFactories.push(factory.name || '(anonymous)');
        }),
      ],
    );
    expect(wrappedFactories.filter((n) => n === 'm1').length).toBe(1);
    expect(wrappedFactories.filter((n) => n === 'm2').length).toBe(1);
  });

  it('a sync member returning a generator keeps its outputs when a FN_WRAPPER is installed', async () => {
    // Regression: fn-wrapper's toGeneratorFactory must yield*-delegate a
    // generator RESULT, otherwise the generator becomes the wrapper
    // generator's return value, is never driven, and the outputs are
    // silently lost whenever any FN_WRAPPER (correlation-id tracking, app
    // snapshots) is active.
    const myState = runInCraftContext(
      () =>
        craftUse(
          state('myState', 0, function* (context) {
            yield* craftPipe(
              context,
              (memberContext) =>
                (function* () {
                  yield* craftMethod('inc', () =>
                    memberContext.update((current) => current + 1),
                  );
                })(),
              function* ({ insertions }) {
                yield* craftMethod('incTwice', () => {
                  insertions.inc();
                  return insertions.inc();
                });
              },
            );
          }),
        ),
      [
        provideFnWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          function* (factory, thisArg, args) {
            return yield* factory.apply(thisArg, args);
          },
        ),
      ],
    );

    expect(typeof myState.inc).toBe('function');
    myState.inc();
    expect(craftUse(myState())).toBe(1);
    myState.incTwice();
    expect(craftUse(myState())).toBe(3);
  });

  it('a throwing member propagates at construction and wrappers observe it', async () => {
    const caught: unknown[] = [];
    expect(() =>
      runInCraftContext(
        () =>
          craftUse(
            state('counter', 0, function* (context) {
              yield* craftPipe(
                context,
                function* () {
                  yield* craftMethod('ok', () => 1);
                },
                function* () {
                  throw new Error('member boom');
                },
              );
            }),
          ),
        [
          provideFnWrapper(
            'Warning: dependency injection here is not type-safe and may fail at runtime',
            function* (factory, thisArg, args) {
              try {
                return yield* factory.apply(thisArg, args);
              } catch (error) {
                caught.push(error);
                throw error;
              }
            },
          ),
        ],
      ),
    ).toThrow('member boom');
    expect(caught.map((c) => (c as Error).message)).toContain('member boom');
  });
});

describe('craftPipe — injector capture timing', () => {
  it('outside an injection context, construction throws like the direct forms', async () => {
    expect(() =>
      craftUse(
        state('counter', 0, function* (context) {
          yield* craftPipe(
            context,
            function* ({ update }) {
              yield* craftMethod('inc', () => update((c) => c + 1));
            },
            function* ({ insertions }) {
              yield* craftExpose('inc2', insertions.inc);
            },
          );
        }),
      ),
    ).toThrowError(/injection context/);
  });

  it('constructed inside a context, insertion methods stay callable outside any context', async () => {
    const s = runInCraftContext(() =>
      craftUse(
        state('s', 0, function* (context) {
          yield* craftPipe(
            context,
            function* ({ update }) {
              yield* craftMethod('inc', () => update((c) => c + 1));
            },
            function* ({ state: st }) {
              yield* craftComputed('double', () => craftUse(st()) * 2);
            },
          );
        }),
      ),
    );
    // outside any injection context now
    s.inc();
    expect(craftUse(s())).toBe(1);
    expect(craftUse(s.double())).toBe(2);
  });
});

describe('craftPipe returned by an arrow insertion', () => {
  it('composes on a state and on a query, like a delegating generator', async () => {
    await runInCraftContext(async () => {
      const counter = craftUse(
        state('counter', 1, (context) =>
          craftPipe(
            context,
            function* ({ state }) {
              yield* craftComputed('double', function* () {
                return (yield* state()) * 2;
              });
            },
            function* ({ insertions }) {
              yield* craftComputed('quadruple', function* () {
                return (yield* insertions.double()) * 2;
              });
            },
          ),
        ),
      );
      const users = craftUse(
        query(
          'users',
          { params: () => 'p', loader: async () => 'u' },
          (context) =>
            craftPipe(
              context,
              function* () {
                yield* craftExpose('first', 1);
              },
              function* () {
                yield* craftExpose('second', 2);
              },
            ),
        ),
      );

      expect(craftUse(counter.double())).toBe(2);
      expect(craftUse(counter.quadruple())).toBe(4);
      expect(users.first).toBe(1);
      expect(users.second).toBe(2);
    });
  });
});
