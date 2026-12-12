import { describe, expect, expectTypeOf, it } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import {
  CraftInjector,
  CraftToken,
  inject,
  runInCraftContext,
} from './host/craft-compat';
import { mutation } from './mutation';
import { asyncProcess } from './async-process';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { craftUse } from './craft-use';
import { craftExpose, type HelperDependencyMap } from './craft-primitive-gen';
import type { ResolveGeneratorResult } from './craft-generator-runtime';
import {
  abstract,
  craftService,
  type GetServiceDependencies,
} from './craft-service';
import { query } from './query';
import { state } from './state';
import { withProviders, type ProvidersOperator } from './with-providers';

describe('withProviders on primitives', () => {
  it('offers .pipe only on the primitives that are created lazily', () => {
    CraftTestBed.runInCraftContext(() => {
      const lazy = [
        state('s', 0),
        query('q', { params: () => true, loader: async () => 1 }),
        craftMethod('m', () => 1),
      ];
      for (const primitive of lazy)
        expect(typeof primitive.pipe).toBe('function');

      const eager = craftComputed('c', () => 1);
      // @ts-expect-error a computed is created eagerly and has no `.pipe`.
      expect(eager.pipe).toBeUndefined();
    });
  });

  it('rejects an operator that is not withProviders', () => {
    CraftTestBed.runInCraftContext(() => {
      const gen = state('s', 0);
      // @ts-expect-error only provider operators can be piped onto a primitive.
      expect(() => gen.pipe(() => undefined)).toThrow();
    });
  });

  it('creates the primitive with the piped providers only once yielded', () => {
    CraftTestBed.runInCraftContext(() => {
      let reads = 0;
      const gen = state('s', 0).pipe(
        withProviders(() => {
          reads += 1;
          return [];
        }),
      );
      expect(reads).toBe(0);
      expect(craftUse(craftUse(gen)())).toBe(0);
      expect(reads).toBe(1);
    });
  });

  describe('the injector a primitive is declared in', () => {
    it('is kept when it is consumed with no ambient injector', () => {
      const injector = CraftInjector.create({ providers: [] });
      const declared = runInCraftContext(injector, () => [
        state('s', 0),
        query('q', { params: () => true, loader: async () => 1 }),
        mutation('mu', {
          method: (id: string) => id,
          loader: async () => ({ v: 1 }),
        }),
        asyncProcess('a', {
          method: (id: string) => id,
          loader: async () => ({ v: 1 }),
        }),
        craftMethod('m', () => 1),
      ]);
      for (const primitive of declared) {
        expect(() => craftUse(primitive)).not.toThrow();
      }
    });

    it('wins over the ambient injector of whoever consumes it', () => {
      const token = new CraftToken<string>('where');
      const within = (value: string) =>
        CraftInjector.create({
          providers: [{ provide: token, useValue: value }],
        });
      const [a, b] = [within('A'), within('B')];
      const method = runInCraftContext(a, () =>
        craftMethod('m', () => inject(token)),
      );
      const consumed = runInCraftContext(b, () => craftUse(method));
      expect(consumed()).toBe('A');
    });

    it('does not capture the composition injector when declared without one', () => {
      const token = new CraftToken<string>('owner');
      const within = (value: string) =>
        CraftInjector.create({
          providers: [{ provide: token, useValue: value }],
        });
      const a = within('A');
      const b = within('B');
      const reads: string[] = [];
      const declared = craftMethod('read', () => inject(token));
      const composed = runInCraftContext(a, () =>
        declared.pipe(
          withProviders(() => {
            reads.push(inject(token));
            return [];
          }),
        ),
      );
      const read = runInCraftContext(b, () => craftUse(composed));
      expect(reads).toEqual(['B']);
      expect(read()).toBe('B');
    });
  });

  describe('the former providers key', () => {
    it('is a type error on every primitive config', () => {
      CraftTestBed.runInCraftContext(() => {
        const provider = { provide: new CraftToken<number>('t'), useValue: 1 };
        // @ts-expect-error providers moved to .pipe(withProviders(...)).
        const fromSelf: object = state('s', {
          $self: 0,
          providers: [provider],
        });
        const fromQuery = query('q', {
          // @ts-expect-error providers moved to .pipe(withProviders(...)).
          providers: [provider],
          // @ts-expect-error the overload that remains rejects the config as a whole.
          params: () => true,
          loader: async () => 1,
        });
        const fromAsync = asyncProcess('a', {
          // @ts-expect-error providers moved to .pipe(withProviders(...)).
          providers: [provider],
          method: (id: string) => id,
          loader: async () => ({ v: 1 }),
        });
        expect([fromSelf, fromQuery, fromAsync]).toHaveLength(3);
      });
    });
  });

  describe('lists and dependency proof', () => {
    it('reads a provider list in the declaration injector, even when consumed elsewhere', () => {
      const token = new CraftToken<string>('listToken');
      const a = CraftInjector.create({
        providers: [{ provide: token, useValue: 'A' }],
      });
      const b = CraftInjector.create({
        providers: [{ provide: token, useValue: 'B' }],
      });
      const seen: string[] = [];
      const declared = runInCraftContext(a, () => state('s', 0));
      const composed = runInCraftContext(b, () =>
        declared.pipe(
          withProviders(() => {
            seen.push(inject(token));
            return [];
          }),
        ),
      );
      expect(() =>
        runInCraftContext(b, () => craftUse(composed)),
      ).not.toThrow();
      expect(seen).toEqual(['A']);
    });

    it('does not leave a dependency satisfied by an inserted craftMethod to its parent', () => {
      const { Worker, provideWorker } = craftService(
        { name: 'Worker', providedIn: 'toProvide' },
        function* () {
          yield* craftExpose('value', 1);
        },
      );
      const { Top: _Top } = craftService(
        { name: 'Top', providedIn: 'global' },
        function* () {
          yield* state('count', 0, function* () {
            yield* craftMethod('read', function* () {
              return (yield* Worker()).value;
            }).pipe(withProviders(() => [provideWorker()]));
          });
        },
      );
      expectTypeOf<
        keyof GetServiceDependencies<typeof _Top>['dependencies']
      >().toEqualTypeOf<never>();
    });

    it('does not prove a primitive service from an optional or unbranded list member', () => {
      const { Worker, provideWorker } = craftService(
        { name: 'Worker', providedIn: 'toProvide' },
        function* () {
          yield* craftExpose('value', 1);
        },
      );
      const read = () =>
        craftMethod('read', function* () {
          return (yield* Worker()).value;
        });
      const flag = Boolean(Date.now());
      const _optional = read().pipe(
        withProviders(() => (flag ? [provideWorker()] : [])),
      );
      const workers: ReturnType<typeof provideWorker>[] = [];
      const _widened = read().pipe(withProviders(() => workers));
      const token = new CraftToken<number>('other');
      const plain = { provide: token, useValue: 1 };
      const _unbranded = read().pipe(withProviders(() => [plain]));
      const other: (typeof plain)[] = [];
      const _required = read().pipe(
        withProviders(() => [...other, [provideWorker()]]),
      );
      type Missing<Primitive> = keyof HelperDependencyMap<
        ResolveGeneratorResult<Primitive>
      >;
      expectTypeOf<Missing<typeof _optional>>().toEqualTypeOf<'Worker'>();
      expectTypeOf<Missing<typeof _widened>>().toEqualTypeOf<'Worker'>();
      expectTypeOf<Missing<typeof _unbranded>>().toEqualTypeOf<'Worker'>();
      expectTypeOf<Missing<typeof _required>>().toEqualTypeOf<never>();
    });

    it('only satisfies the provided service and keeps its unsatisfied dependencies through insertion', () => {
      const { ProviderLogger: Logger, provideProviderLogger: provideLogger } =
        craftService(
          { name: 'ProviderLogger', providedIn: 'toProvide' },
          function* () {
            yield* craftExpose('value', 'logged');
          },
        );
      const { ProviderClock: Clock } = craftService(
        { name: 'ProviderClock', providedIn: 'toProvide' },
        function* () {
          yield* craftExpose('value', 'now');
        },
      );
      const { ProviderWorker: Worker, provideProviderWorker: provideWorker } =
        craftService(
          { name: 'ProviderWorker', providedIn: 'toProvide' },
          function* () {
            yield* Logger();
          },
        );
      const { ProviderTop: _Top2 } = craftService(
        { name: 'ProviderTop', providedIn: 'global' },
        function* () {
          yield* state('count', 0, function* () {
            yield* craftMethod('read', function* (suffix: string) {
              const worker = yield* Worker();
              const clock = yield* Clock();
              return worker.providerLogger.value + clock.value + suffix;
            }).pipe(withProviders(() => [provideWorker()]));
          });
        },
      );
      expectTypeOf<
        keyof GetServiceDependencies<typeof _Top2>['dependencies']
      >().toEqualTypeOf<'ProviderClock' | 'ProviderLogger'>();

      const { ProviderFinished: Finished } = craftService(
        { name: 'ProviderFinished', providedIn: 'global' },
        function* () {
          yield* state('finished', 0, function* () {
            yield* craftMethod('read', function* (suffix: string) {
              const worker = yield* Worker();
              return worker.providerLogger.value + suffix;
            })
              .pipe(withProviders(() => [provideWorker()]))
              .pipe(withProviders(() => [provideLogger()]));
          });
        },
      );
      expectTypeOf<
        keyof GetServiceDependencies<typeof Finished>['dependencies']
      >().toEqualTypeOf<never>();
      const finished = CraftTestBed.runInCraftContext(() =>
        craftUse(Finished()),
      );
      expect(craftUse(finished.finished.read('!'))).toBe('logged!');
    });
  });
});

describe('withProviders explicit type arguments', () => {
  const { provideExplicitWorker } = craftService(
    { name: 'ExplicitWorker', providedIn: 'toProvide' },
    function* () {
      yield* craftExpose('value', 1);
    },
  );
  type Worker = ReturnType<typeof provideExplicitWorker>;

  it('keeps the one-argument form, the list type alone', () => {
    const operator = withProviders<readonly [Worker]>(() => [
      provideExplicitWorker(),
    ]);
    expectTypeOf(operator).toEqualTypeOf<
      ProvidersOperator<unknown, readonly [Worker]>
    >();
    // Without a reader to supply, it pipes onto every host.
    state('explicit', 0).pipe(operator);
    // A list that does not match the declared type is rejected.
    // @ts-expect-error the callback returns an empty list.
    withProviders<readonly [Worker]>(() => []);
  });

  it('keeps the two-argument form, the input and the list type', () => {
    const operator = withProviders<readonly [Worker], { readonly id: string }>(
      ({ id }) => {
        expectTypeOf(id).toEqualTypeOf<string>();
        return [provideExplicitWorker()];
      },
    );
    expectTypeOf(operator).toEqualTypeOf<
      ProvidersOperator<{ readonly id: string }, readonly [Worker]>
    >();
    // It needs the input, which a primitive does not supply.
    // @ts-expect-error a primitive supplies no input.
    state('explicit2', 0).pipe(operator);
  });
});

describe('withProviders on services', () => {
  const { PipedCartApi: CartApi, providePipedCartApi: provideCartApi } =
    craftService(
      { name: 'PipedCartApi', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('total', 42);
      },
    );
  const { PipedClock: Clock, providePipedClock: provideClock } = craftService(
    { name: 'PipedClock', providedIn: 'toProvide' },
    function* () {
      yield* craftExpose('now', 1);
    },
  );

  it('offers .pipe on a concrete service only, and hands the same API back', () => {
    const api = craftService(
      { name: 'PipedSame', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', 1);
      },
    );
    const piped = api.pipe(withProviders(() => []));
    expect(piped).toBe(api);
    expect(Object.keys(api)).not.toContain('pipe');

    const contract = craftService(
      { name: 'PipedAbstract', providedIn: 'abstract' },
      abstract<{ value: number }>(),
    );
    expect('pipe' in contract).toBe(false);
  });

  it('rejects an operator that is not withProviders', () => {
    const api = craftService(
      { name: 'PipedBad2', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', 1);
      },
    );
    // @ts-expect-error only provider operators can be piped onto a service.
    expect(() => api.pipe(() => undefined)).toThrow();
  });

  it('satisfies a service the factory yields with the piped providers', () => {
    const { PipedCheckout, providePipedCheckout } = craftService(
      { name: 'PipedCheckout', providedIn: 'toProvide' },
      function* () {
        const cart = yield* CartApi();
        yield* craftExpose('total', cart.total);
      },
    ).pipe(withProviders(() => [provideCartApi()]));

    CraftTestBed.configureTestingModule({
      providers: [providePipedCheckout()],
    });
    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(PipedCheckout()).total).toBe(42);
    });
  });

  it('keeps the dependency without the pipe and drops it with it', () => {
    const { Plain: _Plain } = craftService(
      { name: 'Plain', providedIn: 'toProvide' },
      function* () {
        yield* CartApi();
      },
    );
    const { Piped: _Piped } = craftService(
      { name: 'Piped', providedIn: 'toProvide' },
      function* () {
        yield* CartApi();
      },
    ).pipe(withProviders(() => [provideCartApi()]));
    const { Partial: _Partial } = craftService(
      { name: 'Partial', providedIn: 'toProvide' },
      function* () {
        yield* CartApi();
        yield* Clock();
      },
    ).pipe(withProviders(() => [provideCartApi()]));
    expectTypeOf<
      keyof GetServiceDependencies<typeof _Plain>['dependencies']
    >().toEqualTypeOf<'PipedCartApi'>();
    expectTypeOf<
      keyof GetServiceDependencies<typeof _Piped>['dependencies']
    >().toEqualTypeOf<never>();
    expectTypeOf<
      keyof GetServiceDependencies<typeof _Partial>['dependencies']
    >().toEqualTypeOf<'PipedClock'>();
  });

  it('takes the dependencies of the piped providers in place of the satisfied ones', () => {
    const { PipedWorker: Worker, providePipedWorker: provideWorker } =
      craftService(
        { name: 'PipedWorker', providedIn: 'toProvide' },
        function* () {
          yield* Clock();
        },
      );
    const { PipedTop: _Top } = craftService(
      { name: 'PipedTop', providedIn: 'toProvide' },
      function* () {
        yield* Worker();
      },
    ).pipe(withProviders(() => [provideWorker()]));
    expectTypeOf<
      keyof GetServiceDependencies<typeof _Top>['dependencies']
    >().toEqualTypeOf<'PipedClock'>();
  });

  it('proves nothing from a conditional provider list', () => {
    const flag = Boolean(Date.now());
    const { PipedConditional: _Top } = craftService(
      { name: 'PipedConditional', providedIn: 'toProvide' },
      function* () {
        yield* CartApi();
      },
    ).pipe(withProviders(() => (flag ? [provideCartApi()] : [])));
    expectTypeOf<
      keyof GetServiceDependencies<typeof _Top>['dependencies']
    >().toEqualTypeOf<'PipedCartApi'>();
  });

  it('scopes the providers to the service', () => {
    const { Scoped } = craftService(
      { name: 'Scoped', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', 1);
      },
    ).pipe(withProviders(() => [provideCartApi()]));
    void Scoped;
    CraftTestBed.runInCraftContext(() => {
      expect(() => craftUse(CartApi())).toThrow();
    });
  });

  it('accumulates several pipes', () => {
    const { Multi, provideMulti } = craftService(
      { name: 'Multi', providedIn: 'toProvide' },
      function* () {
        const cart = yield* CartApi();
        const clock = yield* Clock();
        yield* craftExpose('sum', cart.total + clock.now);
      },
    )
      .pipe(withProviders(() => [provideCartApi()]))
      .pipe(withProviders(() => [provideClock()]));
    CraftTestBed.configureTestingModule({ providers: [provideMulti()] });
    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Multi()).sum).toBe(43);
    });
  });
});
