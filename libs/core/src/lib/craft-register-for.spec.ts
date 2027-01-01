import {
  DestroyRef,
  CraftInjector,
  runInCraftContext,
} from './host/craft-compat';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  CRAFT_REGISTRATION_TARGET,
  createRegisterForRegistry,
  ɵinjectRegisterForRegistries,
  ɵregisterCraftTarget,
  type RegisterForSignal,
} from './craft-register-for-runtime';
import { craftRegisterFor } from './craft-register-for';
import { craftMethod } from './craft-method';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { state } from './state';
import {
  provideServiceYieldWrapper,
  runCraftGenerator,
  SERVICE_YIELD_REQUEST_MARKER,
} from './craft-generator-runtime';
import { provideCraftTargetWrapper } from './craft-target-runtime';

describe('craftRegisterFor runtime', () => {
  it('publishes a group and removes it when its cleanup runs', () => {
    const registry = createRegisterForRegistry(
      [
        {
          key: 'Counter',
          matches: (candidate) =>
            typeof candidate === 'object' &&
            candidate !== null &&
            Reflect.get(candidate, 'kind') === 'service' &&
            Reflect.get(candidate, 'name') === 'Counter',
        },
      ],
      { includeGlobal: true },
    );
    const counter = { increment: () => undefined };

    expect(registry.signalFor('Counter')()).toBeUndefined();
    const cleanup = registry.registerService(
      'Counter',
      counter,
      'service:Counter#1',
      'toProvide',
    );
    expect(registry.signalFor('Counter')()).toEqual([
      { hostName: 'service:Counter#1', ref: counter },
    ]);

    cleanup();
    expect(registry.signalFor('Counter')()).toBeUndefined();
  });

  it('deduplicates repeated resolution of the same reference', () => {
    const registry = createRegisterForRegistry(
      [{ key: 'Counter', matches: () => true }],
      { includeGlobal: true },
    );
    const counter = {};

    registry.registerService('Counter', counter, 'service:Counter#1');
    registry.registerService('Counter', counter, 'service:Counter#1');

    expect(registry.signalFor('Counter')()?.length).toBe(1);
  });

  it('can exclude global services', () => {
    const registry = createRegisterForRegistry(
      [{ key: 'Counter', matches: () => true }],
      { includeGlobal: false },
    );

    registry.registerService('Counter', {}, 'service:Counter#1', 'global');

    expect(registry.signalFor('Counter')()).toBeUndefined();
  });

  it('wraps each service yield with its service metadata', () => {
    const seen: string[] = [];
    const injector = CraftInjector.create({
      providers: [
        provideServiceYieldWrapper(
          'test service yield wrapper',
          function* (context, next) {
            seen.push(`${context.name}:${context.providedIn}`);
            return yield* next();
          },
        ),
      ],
    });

    function* source(): Generator<unknown, unknown, unknown> {
      return yield {
        [SERVICE_YIELD_REQUEST_MARKER]: true,
        name: 'Counter',
        providedIn: 'toProvide',
        resolve: () => 'counter',
      };
    }

    expect(
      runCraftGenerator({
        iterator: source(),
        injector,
        hostScope: 'function',
        invalidYieldErrorMessage: 'invalid',
        multipleAppStartErrorMessage: 'multiple',
      }).value,
    ).toBe('counter');
    expect(seen).toEqual(['Counter:toProvide']);
  });

  it('matches Craft targets by object identity', () => {
    const target = () => undefined;
    Object.defineProperty(target, CRAFT_REGISTRATION_TARGET, {
      value: { kind: 'component', name: 'Child' },
    });
    const registry = createRegisterForRegistry(
      [{ key: 'Child', matches: (candidate) => candidate === target }],
      { includeGlobal: true },
    );
    const context = {};

    registry.registerTarget(target, context, 'component:Child#1');
    expect(registry.signalFor('Child')()).toEqual([
      { hostName: 'component:Child#1', ref: context },
    ]);
  });

  it('runs Craft target wrappers and forwards context overrides', () => {
    const target = (() => undefined) as unknown as {
      readonly [CRAFT_REGISTRATION_TARGET]: {
        readonly kind: 'component';
        readonly name: 'Child';
      };
    };
    Object.defineProperty(target, CRAFT_REGISTRATION_TARGET, {
      value: { kind: 'component', name: 'Child' },
    });

    const seen: string[] = [];
    const injector = CraftInjector.create({
      providers: [
        provideCraftTargetWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          function* (context, next) {
            seen.push(`outer:${context.hostName}`);
            const dependency = yield {
              [SERVICE_YIELD_REQUEST_MARKER]: true,
              name: 'TargetTagService',
              providedIn: 'function',
              resolve: () => 'tag',
            };
            seen.push(`dependency:${dependency}`);
            const release = yield* next({
              hostName: `tagged:${context.hostName}`,
            });
            return () => {
              release();
              seen.push('released');
            };
          },
        ),
        provideCraftTargetWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          function* (context, next) {
            seen.push(`inner:${context.hostName}`);
            return yield* next();
          },
        ),
      ],
    });

    const release = ɵregisterCraftTarget(
      injector,
      target,
      {},
      'component:Child#1',
      false,
    );

    expect(seen).toEqual([
      'outer:component:Child#1',
      'dependency:tag',
      'inner:tagged:component:Child#1',
    ]);

    release();
    expect(seen).toEqual([
      'outer:component:Child#1',
      'dependency:tag',
      'inner:tagged:component:Child#1',
      'released',
    ]);
  });

  it('supports partial exposure through the live group signal', () => {
    const target = (() => undefined) as unknown as {
      readonly [CRAFT_REGISTRATION_TARGET]: {
        readonly kind: 'component';
        readonly name: 'Child';
        readonly instance: unknown;
      };
    };
    Object.defineProperty(target, CRAFT_REGISTRATION_TARGET, {
      value: { kind: 'component', name: 'Child' },
    });

    const { RegisterForChild, provideRegisterForChild } = craftRegisterFor(
      'Child',
      [target],
      ({ Child }) => ({
        total: () => Child()?.length ?? 0,
      }),
    );
    const injector = CraftInjector.create({
      providers: [provideRegisterForChild()],
    });
    const child = {};
    const release = ɵregisterCraftTarget(
      injector,
      target,
      child,
      'component:Child#1',
      false,
    );

    const exposed = runInCraftContext(
      injector,
      () =>
        runCraftGenerator({
          iterator: (function* () {
            return yield* RegisterForChild(undefined, ({ $self }) => ({
              total: () => $self()?.length ?? 0,
            }));
          })(),
          injector,
          hostScope: 'function',
          invalidYieldErrorMessage: 'invalid',
          multipleAppStartErrorMessage: 'multiple',
        }).value,
    );

    expect(exposed).toEqual({ total: expect.any(Function) });
    expect((exposed as { total: () => number }).total()).toBe(1);

    const direct = runInCraftContext(
      injector,
      () =>
        runCraftGenerator({
          iterator: (function* () {
            return yield* RegisterForChild();
          })(),
          injector,
          hostScope: 'function',
          invalidYieldErrorMessage: 'invalid',
          multipleAppStartErrorMessage: 'multiple',
        }).value,
    ) as RegisterForSignal<unknown> & { total: () => number };

    expect(direct()).toHaveLength(1);
    expect(direct.total()).toBe(1);

    const derived = runInCraftContext(
      injector,
      () =>
        runCraftGenerator({
          iterator: (function* () {
            return yield* RegisterForChild.total();
          })(),
          injector,
          hostScope: 'function',
          invalidYieldErrorMessage: 'invalid',
          multipleAppStartErrorMessage: 'multiple',
        }).value,
    );

    expect(derived).toBeInstanceOf(Function);
    expect((derived as () => number)()).toBe(1);

    release();
    expect(direct()).toBeUndefined();
    expect(direct.total()).toBe(0);
  });

  it('keeps multiple named registries independent in one injector', () => {
    const target = (() => undefined) as unknown as {
      readonly [CRAFT_REGISTRATION_TARGET]: {
        readonly kind: 'component';
        readonly name: 'Child';
        readonly instance: unknown;
      };
    };
    Object.defineProperty(target, CRAFT_REGISTRATION_TARGET, {
      value: { kind: 'component', name: 'Child' },
    });

    const first = craftRegisterFor('First', [target]);
    const second = craftRegisterFor('Second', [target]);
    const injector = CraftInjector.create({
      providers: [
        first.provideRegisterForFirst(),
        second.provideRegisterForSecond(),
      ],
    });
    const release = ɵregisterCraftTarget(
      injector,
      target,
      {},
      'component:Child#1',
      false,
    );
    const registries = ɵinjectRegisterForRegistries(injector);
    expect(registries).toHaveLength(2);
    expect(registries[0]!.signalFor('Child')()).toHaveLength(1);
    expect(registries[1]!.signalFor('Child')()).toHaveLength(1);

    release();
    expect(registries[0]!.signalFor('Child')()).toBeUndefined();
    expect(registries[1]!.signalFor('Child')()).toBeUndefined();
  });
});

describe('craft target registration without wrappers', () => {
  function registrationTarget(name: string) {
    const target = () => undefined;
    Object.defineProperty(target, CRAFT_REGISTRATION_TARGET, {
      value: { kind: 'component', name },
    });
    return target;
  }

  it('returns the same no-op release and inscribes nothing in the DestroyRef', () => {
    const injector = CraftInjector.create({ providers: [] });
    const destroyRef = injector.get(DestroyRef);
    const onDestroy = vi.spyOn(destroyRef, 'onDestroy');

    const first = ɵregisterCraftTarget(
      injector,
      registrationTarget('A'),
      {},
      'component:A#1',
    );
    const second = ɵregisterCraftTarget(
      injector,
      registrationTarget('B'),
      {},
      'component:B#2',
    );
    expect(first).toBe(second);
    // A release that releases nothing is not worth a callback per target.
    expect(onDestroy).not.toHaveBeenCalled();

    const manual = ɵregisterCraftTarget(
      injector,
      registrationTarget('C'),
      {},
      'component:C#3',
      false,
    );
    expect(manual).toBe(first);
    expect(onDestroy).not.toHaveBeenCalled();
    expect(() => first()).not.toThrow();
    expect(() => injector.destroy()).not.toThrow();
  });
});

describe('craftRegisterFor with services used by state methods', () => {
  it('keeps a service a living state still uses when another user of it is destroyed', () => {
    const { Cart, provideCart } = craftService(
      { name: 'Cart', providedIn: 'toProvide' },
      function* () {
        yield* state('total', 0, function* ({ update }) {
          yield* craftMethod('add', () => update((value) => value + 1));
        });
      },
    );
    const { RegisterForCart, provideRegisterForCart } = craftRegisterFor(
      'Cart',
      Cart,
    );
    const page = CraftInjector.create({
      providers: [...provideRegisterForCart(), provideCart()],
    });
    onTestFinished(() => page.destroy());
    const cart = runInCraftContext(page, () => craftUse(RegisterForCart()));

    // Two states, each in a scope of its own, with a method that uses the cart.
    // The method names differ on purpose: the group tells the users of a service
    // apart by that name.
    const listView = CraftInjector.create({ providers: [], parent: page });
    const list = runInCraftContext(listView, () =>
      craftUse(
        state('list', 0, function* () {
          yield* craftMethod('buy', function* () {
            const { total } = yield* Cart();
            yield* total.add();
          });
        }),
      ),
    );
    const detailsView = CraftInjector.create({ providers: [], parent: page });
    const details = runInCraftContext(detailsView, () =>
      craftUse(
        state('details', 0, function* () {
          yield* craftMethod('buyAgain', function* () {
            const { total } = yield* Cart();
            yield* total.add();
          });
        }),
      ),
    );
    craftUse(list.buy());
    craftUse(details.buyAgain());

    listView.destroy();

    // How many entries one service has is not the point: it is still there.
    const refs = (cart() ?? []).map(({ ref }) => ref);
    expect(refs).not.toHaveLength(0);
    expect(craftUse(refs[0]!.total())).toBe(2);
  });
});
