// @vitest-environment jsdom
import { provideCraftRouter } from './craft-router';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { craftException } from './craft-exception';
import { craftService } from './craft-service';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { craftUse } from './craft-use';
import { insertStatePipe } from './insert-typed-pipes';
import {
  deepYieldable,
  createDeepYieldableReactiveValue,
  insertDeepYieldable,
  isDeepYieldable,
  provideReactiveReadObserver,
  type ReactiveReadEdge,
} from './reactive-read';
import { state } from './state';
import { query } from './query';
import { mutation } from './mutation';
import { asyncProcess } from './async-process';
import { queryParams } from './query-params';

describe('yieldable reactive reads', () => {
  beforeEach(() => CraftTestBed.resetTestingModule());

  it('reads the root state and a chain of insertion computed values with yield*', () => {
    const counter = CraftTestBed.runInCraftContext(() =>
      craftUse(
        state(
          'counter',
          1,
          insertStatePipe(
            function* ({ state, set }) {
              yield* craftMethod('setValue', (value: number) => set(value));
              yield* craftComputed('doubled', function* () {
                return (yield* state()) * 2;
              });
            },
            function* ({ insertions }) {
              yield* craftComputed('tripled', function* () {
                return (yield* insertions.doubled()) * 3;
              });
            },
            function* ({ insertions }) {
              yield* craftComputed('quadrupled', function* () {
                return (yield* insertions.tripled()) * 4;
              });
            },
          ),
        ),
      ),
    );

    expect(craftUse(counter())).toBe(1);
    expect(craftUse(counter.doubled())).toBe(2);
    expect(craftUse(counter.tripled())).toBe(6);
    expect(craftUse(counter.quadrupled())).toBe(24);

    craftUse(counter.setValue(2));

    expect(craftUse(counter())).toBe(2);
    expect(craftUse(counter.doubled())).toBe(4);
    expect(craftUse(counter.tripled())).toBe(12);
    expect(craftUse(counter.quadrupled())).toBe(48);
  });

  it('supports direct propagation and traces every computed dependency edge', () => {
    const edges: ReactiveReadEdge[] = [];
    CraftTestBed.configureTestingModule({
      providers: [provideReactiveReadObserver((edge) => edges.push(edge))],
    });

    const counter = CraftTestBed.runInCraftContext(() =>
      craftUse(
        state(
          'counter',
          3,
          insertStatePipe(
            function* ({ state }) {
              yield* craftComputed('forwarded', function* () {
                return yield* state();
              });
            },
            function* ({ insertions }) {
              yield* craftComputed('derived', function* () {
                return (yield* insertions.forwarded()) + 1;
              });
            },
          ),
        ),
      ),
    );

    expect(craftUse(counter.derived())).toBe(4);
    expect(
      edges.map(({ reader, dependency }) => [reader?.name, dependency.name]),
    ).toEqual(
      expect.arrayContaining([
        ['derived', 'forwarded'],
        ['forwarded', 'counter'],
      ]),
    );
  });

  it('projects object readers lazily, stably and with the full path', () => {
    const edges: ReactiveReadEdge[] = [];
    CraftTestBed.configureTestingModule({
      providers: [provideReactiveReadObserver((edge) => edges.push(edge))],
    });

    const source = signal({ id: 1, profile: { name: 'Ada' } });
    const user = CraftTestBed.runInCraftContext(() =>
      craftUse(state('user', source, insertDeepYieldable())),
    );

    const id = user.id;
    expect(id).toBe(user.id);
    expect(craftUse(id())).toBe(1);
    expect(craftUse(user.profile.name())).toBe('Ada');

    const displayName = CraftTestBed.runInCraftContext(() =>
      craftUse(
        craftComputed('displayName', function* () {
          return yield* user.profile.name();
        }),
      ),
    );
    expect(craftUse(displayName())).toBe('Ada');
    expect(
      edges.some(
        ({ reader, dependency }) =>
          reader?.name === 'displayName' &&
          dependency.path === 'user.profile.name',
      ),
    ).toBe(true);

    source.set({ id: 2, profile: { name: 'Grace' } });
    expect(craftUse(id())).toBe(2);
    expect(craftUse(user.profile.name())).toBe('Grace');
  });

  it('can expose one deep-yieldable state property without deepifying the root', () => {
    const catalog = CraftTestBed.runInCraftContext(() =>
      craftUse(
        state(
          'catalog',
          { products: [{ id: 1, name: 'Apple' }] },
          insertDeepYieldable('products'),
        ),
      ),
    );

    expect(isDeepYieldable(catalog)).toBe(false);
    expect('products' in catalog).toBe(false);
    expect(isDeepYieldable(catalog.deepYieldableProducts)).toBe(true);
    expect(craftUse(catalog.deepYieldableProducts())).toEqual([
      { id: 1, name: 'Apple' },
    ]);
  });

  it('preserves the named deep-yieldable property through insertStatePipe', () => {
    const catalog = CraftTestBed.runInCraftContext(() =>
      craftUse(
        state(
          'pipedCatalog',
          { products: [{ id: 1 }] },
          insertStatePipe(insertDeepYieldable('products'), function* () {}),
        ),
      ),
    );

    expect(isDeepYieldable(catalog.deepYieldableProducts)).toBe(true);
    expect(craftUse(catalog.deepYieldableProducts())).toEqual([{ id: 1 }]);
  });

  it('adapts a plain yieldable input without reading it during construction', () => {
    let reads = 0;
    const rawUser = function* () {
      reads++;
      return { id: 7 };
    };
    const user = deepYieldable(rawUser);

    expect(reads).toBe(0);
    expect(craftUse(user.id())).toBe(7);
    expect(reads).toBe(1);
  });

  it('projects resource exception buckets as deep reactive readers', () => {
    const loaderException = craftException(
      { _tag: 'PROFILE_NOT_FOUND' },
      { userId: 'user-404' },
    );
    const paramsException = craftException(
      { _tag: 'INVALID_PROFILE_ID' },
      { reason: 'missing' },
    );
    const source = signal<{
      list: (typeof paramsException | typeof loaderException)[];
      params: typeof paramsException | undefined;
      loader: typeof loaderException | undefined;
    }>({
      list: [paramsException, loaderException],
      params: paramsException,
      loader: loaderException,
    });
    const exceptions = CraftTestBed.runInCraftContext(() =>
      createDeepYieldableReactiveValue(source, 'exceptions', {
        primitive: 'query',
        path: 'profileQuery.exceptions',
      }),
    );

    expect(craftUse(exceptions.loader())).toBe(loaderException);
    expect(craftUse(exceptions.params())).toBe(paramsException);
    expect(craftUse(exceptions.list())).toEqual([
      paramsException,
      loaderException,
    ]);

    source.set({
      list: [],
      params: undefined,
      loader: undefined,
    });
    expect(craftUse(exceptions.loader())).toBeUndefined();
    expect(craftUse(exceptions.params())).toBeUndefined();
    expect(craftUse(exceptions.list())).toEqual([]);
  });

  it('rejects unknown yields with the craftComputed-specific error', () => {
    const invalid = CraftTestBed.runInCraftContext(() =>
      craftUse(
        craftComputed('invalid', function* () {
          yield { unknown: true };
          return 1;
        }),
      ),
    );

    expect(() => craftUse(invalid())).toThrow(
      'craftComputed generators can only yield Craft dependencies and reactive read requests; received an unknown yield.',
    );
  });

  it('adapts nested reactive properties of query, mutation and asyncProcess', () => {
    CraftTestBed.configureTestingModule({
      providers: [...provideCraftRouter([])],
    });
    const refs = CraftTestBed.runInCraftContext(() => ({
      query: craftUse(
        query('users', {
          params: () => 'all',
          loader: async () => [{ id: 1 }],
        }),
      ),
      mutation: craftUse(
        mutation('saveUser', {
          method: (id: number) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      ),
      asyncProcess: craftUse(
        asyncProcess('calculate', {
          method: (value: number) => value,
          loader: async ({ params }) => ({ result: params * 2 }),
        }),
      ),
      queryParams: craftUse(
        queryParams('filters', {
          state: {
            page: {
              fallbackValue: 1,
              codec: {
                decode: Number,
                encode: String,
              },
            },
          },
        }),
      ),
    }));

    expect(craftUse(refs.query.status())).toBe('loading');
    expect(craftUse(refs.query.value())).toBeUndefined();
    expect(craftUse(refs.query.hasException())).toBe(false);
    expect(craftUse(refs.query.resource.status())).toBe('loading');

    expect(craftUse(refs.mutation.status())).toBe('idle');
    expect(craftUse(refs.mutation.value())).toBeUndefined();

    expect(craftUse(refs.asyncProcess.status())).toBe('idle');
    expect(craftUse(refs.asyncProcess.value())).toBeUndefined();
    expect(craftUse(refs.asyncProcess.hasException())).toBe(false);
    expect(craftUse(refs.queryParams())).toEqual({ page: 1 });
    expect(craftUse(refs.queryParams.hasException())).toBe(false);
  });
});

describe('selected resource readers', () => {
  beforeEach(() => CraftTestBed.resetTestingModule());

  const never = () => new Promise<number>(() => undefined);

  it.each([
    [
      'mutation',
      function* () {
        const run = craftUse(
          mutation('run', {
            method: (id: string) => id,
            identifier: (id) => id,
            loader: never,
          }),
        );
        run.mutate('a');
        return run;
      },
    ],
    [
      'asyncProcess',
      function* () {
        const run = craftUse(
          asyncProcess('run', {
            method: (id: string) => id,
            identifier: (id) => id,
            loader: never,
          }),
        );
        run.method('a');
        return run;
      },
    ],
    [
      'query',
      function* () {
        return craftUse(
          query('run', {
            params: () => 'a',
            identifier: (id) => id,
            loader: never,
          }),
        );
      },
    ],
  ])('reads select(id).isLoading() of a %s with yield*', async (_, create) => {
    const busy = CraftTestBed.runInCraftContext(() => {
      const resource = create().next().value as {
        select(id: string):
          | { isLoading(): Generator<never, boolean, unknown> }
          | undefined;
      };
      return craftUse(
        craftComputed('busy', function* () {
          const selected = resource.select('a');
          return selected ? String(yield* selected.isLoading()) : 'none';
        }),
      );
    });
    await CraftTestBed.tick();

    expect(craftUse(busy())).toBe('true');
  });
});

describe('deepYieldable over a shared source', () => {
  beforeEach(() => CraftTestBed.resetTestingModule());

  it.each(['apply', 'call', 'bind'] as const)(
    'keeps %s of a projected reader',
    (member) => {
      const reader = deepYieldable(function* () {
        return { id: 1 };
      });

      expect(reader[member as keyof typeof reader]).toBe(
        Function.prototype[member],
      );
    },
  );

  it('can be run by a wrapper written with factory.apply', () => {
    const reader = deepYieldable(function* () {
      return ['a', 'b'];
    });
    // oxlint-disable-next-line prefer-spread -- `.apply` is what is tested
    const wrapped = (...args: []) => reader.apply(undefined, args);

    expect(craftUse(wrapped())).toEqual(['a', 'b']);
  });

  it('leaves the source unmarked and usable as a plain reader', () => {
    const source = CraftTestBed.runInCraftContext(() =>
      craftUse(state('rows', [{ id: 1 }])),
    );

    const deep = deepYieldable(source);
    const holder = { plain: source };

    expect(isDeepYieldable(deep)).toBe(true);
    expect(isDeepYieldable(source)).toBe(false);
    expect('__craftDeepYieldable' in source).toBe(false);
    expect(craftUse(holder.plain())).toEqual([{ id: 1 }]);
    expect(craftUse(deep())).toEqual([{ id: 1 }]);
  });

  it('accepts a frozen reader', () => {
    const reader = Object.freeze(function* () {
      return { id: 1 };
    });

    expect(() => deepYieldable(reader)).not.toThrow();
  });
});

describe('a method named `next`', () => {
  it('is a method, not the sign of a running generator', () => {
    const { Steps } = craftService(
      { name: 'Steps', providedIn: 'global' },
      function* () {
        const step = yield* state('step', 1, function* ({ update }) {
          yield* craftMethod('next', () => update((value) => value + 1));
        });
        yield* craftComputed('label', function* () {
          return `step ${yield* step()}`;
        });
      },
    );
    const { injector } = setupCraftServiceTest();
    injector.run(() => {
      expect(craftUse(Steps.label())).toBe('step 1');
      craftUse(Steps.step.next());
      expect(craftUse(Steps.label())).toBe('step 2');
    });
  });
});
