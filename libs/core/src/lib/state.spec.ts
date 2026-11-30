import {
  computed,
  linkedSignal,
  Signal,
  signal,
} from './host/craft-compat';
import { state, StateOutput } from './state';
import { signalSource } from './signal-source';
import { afterRecomputation } from './after-recomputation';
import { Source$, source$ } from './source$';
import { on$ } from './on$';
import type { InsertionStateFactoryContext } from './query.core';
import { craftPipe } from './craft-pipe';
import { craftService, type CraftServiceProvider } from './craft-service';
import type { ExtractDeps } from './branded-component/branded-component';
import {
  provideFnWrapObserver,
  provideFnWrapper,
  type FnWrapper,
} from './fn-wrapper';
import {
  injectStateMethodRuntimeContext,
  type StateMethodRuntimeContext,
} from './state-method-runtime-context';
import { craftUse } from './craft-use';
import { createYieldableReactiveValue } from './reactive-read';
import type { YieldableInvocation } from './yieldable';
import { craftSignal } from './host/craft-signal';
import {
  setupCraftServiceTest,
} from './setup-craft-service-test';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';
import { craftComputed } from './craft-computed';

const { StateSpecHost } = craftService(
  { name: 'StateSpecHost', providedIn: 'global' },
  function* () {
    // Nothing to expose.
  },
);

const runInInjectionContext = <T>(
  fn: () => T,
  extraProviders: CraftServiceProvider[] = [],
): T => {
  const { injector } =
    extraProviders.length === 0
      ? setupCraftServiceTest()
      : setupCraftServiceTest(StateSpecHost, {}, { providers: extraProviders });
  return injector.run(fn);
};


describe('state', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('drives a stream reaction generator in its declaring injector and unsubscribes', () => {
    const { injector } = setupCraftServiceTest();
    let next: ((value: number) => void) | undefined;
    const unsubscribe = vi.fn();
    const stream = {
      __craftResourceMethodStream: true as const,
      __craftResourceMethodStreamTypes: undefined as
        | { params: number; yielded: never }
        | undefined,
      subscribe(observer: { next(value: number): void }) {
        next = observer.next;
        return { unsubscribe };
      },
    };
    const counter = injector.run(() =>
      craftUse(state('streamCount', 0, function* ({ set }) {
        yield* on$(stream, function* (value) {
          yield* StateSpecHost();
          yield* set(value);
        });
      })),
    );
    next?.(7);
    expect(craftUse(counter())).toBe(7);
    injector.destroy();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('should expose the root state mutation context to method wrappers', async () => {
    let runtimeContext: StateMethodRuntimeContext | undefined;
    runInInjectionContext(
      () => {
        const counter = craftUse(
          state('counter', 0, function* ({ update }) {
            yield* craftMethod('increment', () =>
              update((current) => current + 1),
            );
          }),
        );

        counter.increment();

        expect(runtimeContext?.kind).toBe('state');
        expect(runtimeContext?.get()).toBe(1);
        expect(runtimeContext?.originalSource).toContain('current + 1');
        runtimeContext?.update((current) => Number(current) + 9);
        expect(craftUse(counter())).toBe(10);
      },
      [
        provideFnWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          function* (factory, thisArg, args) {
            runtimeContext = injectStateMethodRuntimeContext();
            return yield* factory.apply(thisArg, args);
          },
        ),
      ],
    );
  });
  it('makes direct callbacks returning set yieldable', async () => {
    runInInjectionContext(() => {
      const dialog = craftUse(
        state('dialogOpen', false, function* ({ set }) {
          yield* craftMethod('open', () => set(true));
          yield* craftMethod('close', () => set(false));
        }),
      );

      const openInvocation = dialog.open();
      expect(craftUse(dialog())).toBe(true);
      expect(craftUse(openInvocation)).toBe(true);

      craftUse(dialog.close());
      expect(craftUse(dialog())).toBe(false);
    });
  });
  it('should expose insertion methods to wrap observers before invocation', async () => {
    const observedSources: string[] = [];
    const observer = provideFnWrapObserver((factory) => {
      const context = injectStateMethodRuntimeContext();
      if (context !== undefined) {
        observedSources.push(factory.toString());
      }
    });

    runInInjectionContext(() => {
      craftUse(
        state(
          'counter',
          { $self: 0, providers: [observer] },
          function* ({ update }) {
            yield* craftMethod('increment', () =>
              update((current) => current + 1),
            );
          },
        ),
      );
    });

    expect(observedSources).toHaveLength(1);
    expect(observedSources[0]).toContain('current + 1');
  });
  it('should create a simple state', async () => {
    runInInjectionContext(() => {
      const myState = craftUse(state('myState', 0));

      expect(myState).toBeDefined();
      expectTypeOf(myState).toMatchTypeOf<StateOutput<number, {}>>();
      expect(craftUse(myState())).toBe(0);

      // @ts-expect-error State mutations must be explicitly exposed through an insertion.
      type _ImplicitSet = (typeof myState)['set'];
      expect(Reflect.get(myState, 'set')).toBeUndefined();
    });
  });
  it('should create a signal state', async () => {
    runInInjectionContext(() => {
      const origin = signal(5);
      const myState = craftUse(
        state(
          'myState',
          linkedSignal(() => origin() * 2),
        ),
      );

      expect(myState).toBeDefined();
      expectTypeOf(myState).toMatchTypeOf<StateOutput<number, {}>>();
      expect(craftUse(myState())).toBe(10);
    });
  });

  it('keeps an readonly computed state live', async () => {
    runInInjectionContext(() => {
      const origin = signal(5);
      const readonlyState = computed(() => origin() * 2);
      const myState = craftUse(state('myState', readonlyState));

      expect(craftUse(myState())).toBe(10);

      origin.set(6);

      expect(craftUse(myState())).toBe(12);
    });
  });

  it('writes through when initialized from a Craft writable signal', async () => {
    runInInjectionContext(() => {
      const origin = craftSignal(5);
      const myState = craftUse(
        state('myState', origin, function* ({ set }) {
          yield* craftMethod('replace', (value: number) => set(value));
        }),
      );

      myState.replace(9);

      expect(origin()).toBe(9);
      expect(craftUse(myState())).toBe(9);
    });
  });

  it('should accept insertion, use to add methods and properties', async () => {
    runInInjectionContext(() => {
      const origin = signal(5);
      const myState = craftUse(
        state(
          'myState',
          linkedSignal(() => origin() * 2),
          function* (context) {
            yield* craftPipe(
              context,
              function* ({ update, set }) {
                yield* craftMethod('increment', () =>
                  update((current) => current + 1),
                );
                yield* craftMethod('reset', () => set(0));
              },
              function* ({ state }) {
                yield* craftComputed(
                  'isOdd',
                  () => craftUse(state()) % 2 === 1,
                );
              },
            );
          },
        ),
      );

      expect(myState).toBeDefined();
      expectTypeOf(myState).toMatchTypeOf<
        StateOutput<
          number,
          {
            increment: () => number;
            reset: () => number;
          } & {
            isOdd: Signal<boolean>;
          }
        >
      >();
      expect(craftUse(myState())).toBe(10);
      expect(craftUse(myState.isOdd())).toBe(false);
      myState.increment();
      expect(craftUse(myState())).toBe(11);
      expect(craftUse(myState.isOdd())).toBe(true);
      myState.reset();
      expect(craftUse(myState())).toBe(0);
      expect(craftUse(myState.isOdd())).toBe(false);
    });
  });

  it('typing: tracks generator dependencies from state config and insertions', async () => {
    const { CounterReader } = craftService(
      { name: 'CounterReader', providedIn: 'global' },
      function* () {
        yield* craftExpose('read', (): number => 2);
      },
    );
    const { CounterStep } = craftService(
      { name: 'CounterStep', providedIn: 'global' },
      function* () {
        yield* craftExpose('step', (): number => 3);
      },
    );

    runInInjectionContext(() => {
      const myState = craftUse(
        state(
          'myState',
          function* () {
            const counter = yield* CounterReader(undefined, ({ read }) => ({
              read,
            }));

            return counter.read();
          },
          function* ({ update }) {
            const counterStep = yield* CounterStep();

            yield* craftMethod('increment', () =>
              update((current) => current + counterStep.step()),
            );
          },
        ),
      );

      expectTypeOf(craftUse(myState())).toEqualTypeOf<number>();
      expectTypeOf<ExtractDeps<typeof myState>>().toEqualTypeOf<{
        CounterReader: {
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
        CounterStep: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
        };
      }>();
    });
  });

  it('should resolve generator state config and generator insertions', async () => {
    const { CounterReaderRuntime } = craftService(
      { name: 'CounterReaderRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose('read', (): number => 2);
      },
    );
    const { CounterStepRuntime } = craftService(
      { name: 'CounterStepRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose('step', (): number => 3);
      },
    );

    runInInjectionContext(() => {
      const myState = craftUse(
        state(
          'myState',
          function* () {
            const counter = yield* CounterReaderRuntime(
              undefined,
              ({ read }) => ({
                read,
              }),
            );

            return counter.read();
          },
          function* ({ update }) {
            const counterStep = yield* CounterStepRuntime();

            yield* craftMethod('increment', () =>
              update((current) => current + counterStep.step()),
            );
          },
        ),
      );

      expect(craftUse(myState())).toBe(2);
      myState.increment();
      expect(craftUse(myState())).toBe(5);
    });
  });

  it('methods can be bind to a source, but not exposed', async () => {
    await runInInjectionContext(async () => {
      const sourceSignal = signalSource<number>('sourceSignal');
      const myState = craftUse(
        state('myState', 0, function* ({ set }) {
          yield* craftExpose(
            'setValue',
            afterRecomputation(sourceSignal, (value) => {
              set(value);
            }),
          );
          yield* craftMethod('reset', () => set(0));
        }),
      );

      expect(myState).toBeDefined();
      expectTypeOf(craftUse(myState())).toEqualTypeOf<number>();
      expect(craftUse(myState())).toBe(0);

      //@ts-expect-error setValue should not be exposed
      type _ShouldNotBeExposed = (typeof myState)['setValue'];
      await vi.runAllTimersAsync();

      sourceSignal.set(34);
      await vi.runAllTimersAsync();
      console.log('post myState()', craftUse(myState()));
      expect(craftUse(myState())).toBe(34);

      myState.reset();
      await vi.runAllTimersAsync();
      expect(craftUse(myState())).toBe(0);
    });
  });

  it('reacts to a Craft reader passed to afterRecomputation', async () => {
    await runInInjectionContext(async () => {
      const source = signal<number | undefined>(undefined);
      const reader = createYieldableReactiveValue(source, 'source');
      const values: Array<number | undefined> = [];
      const result = craftUse(
        state('result', 7, function* ({ set }) {
          yield* craftExpose(
            'updateOnRecomputation',
            afterRecomputation(reader, (value) => {
              values.push(value);
              if (value !== undefined) set(value);
            }),
          );
        }),
      );

      await vi.runAllTimersAsync();
      expect(values).toEqual([]);
      expect(craftUse(result())).toBe(7);

      source.set(12);
      await vi.runAllTimersAsync();
      source.set(undefined);
      await vi.runAllTimersAsync();
      source.set(0);
      await vi.runAllTimersAsync();

      expect(values).toEqual([12, 0]);
      expect(craftUse(result())).toBe(0);
    });
  });

  it('methods can be bind to a source$, but not exposed', async () => {
    await runInInjectionContext(async () => {
      const sourceSignal = source$<number>('sourceSignal');
      const myState = craftUse(
        state('myState', 0, function* ({ set }) {
          yield* on$(sourceSignal, (value) => {
            set(value);
          });
          yield* craftMethod('reset', () => set(0));
        }),
      );

      expect(myState).toBeDefined();
      expectTypeOf(craftUse(myState())).toEqualTypeOf<number>();
      expect(craftUse(myState())).toBe(0);

      //@ts-expect-error setValue should not be exposed
      type _ShouldNotBeExposed = (typeof myState)['setValue'];
      await vi.runAllTimersAsync();

      sourceSignal.emit(34);
      console.log('post myState()', craftUse(myState()));
      expect(craftUse(myState())).toBe(34);

      myState.reset();
      expect(craftUse(myState())).toBe(0);
    });
  });

  it('should expose root source$ insertions as callable methods', async () => {
    await runInInjectionContext(async () => {
      const myState = craftUse(
        state('myState', 0, function* (context) {
          yield* craftPipe(
            context,
            function* ({ set }) {
              yield* source$<void, 'resetAll$'>('resetAll$');
              yield* craftMethod('increment', () => set(1));
            },
            function* ({ insertions: { resetAll$ }, set }) {
              yield* on$(resetAll$, () => set(0));
            },
          );
        }),
      );

      craftUse(myState.increment());
      expect(craftUse(myState())).toBe(1);

      craftUse(myState.resetAll$());
      expect(craftUse(myState())).toBe(0);
    });
  });

  it('it should work with a linked signal as readonly', async () => {
    await runInInjectionContext(async () => {
      const myRefSigal = signal([0]);
      const insertion = function* ({
        set,
        state,
      }: InsertionStateFactoryContext<number[], {}>) {
        yield* craftMethod(
          'addNumber',
          (numberValue: number): YieldableInvocation<never, number[]> => {
            const stateValue = craftUse(state());
            return set([...stateValue, numberValue]);
          },
        );
        yield* craftMethod(
          'filterNumber',
          (filterValue: number): YieldableInvocation<never, number[]> => {
            const stateValue = craftUse(state());
            return set(stateValue.filter((num) => num !== filterValue));
          },
        );
      };

      const s = craftUse(
        state('s', linkedSignal(() => myRefSigal()).asReadonly(), insertion),
      );
      expect(craftUse(s())).toEqual([0]);
    });
  });
});

describe('state — $self config with providers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should resolve $self plain value identically to the direct form', async () => {
    runInInjectionContext(() => {
      const myState = craftUse(state('myState', { $self: 42 }));

      expectTypeOf(myState).toMatchTypeOf<StateOutput<number, {}>>();
      expect(craftUse(myState())).toBe(42);
    });
  });

  it('should resolve $self signal value', async () => {
    runInInjectionContext(() => {
      const src = signal(7);
      const myState = craftUse(state('myState', { $self: src }));

      expectTypeOf(craftUse(myState())).toEqualTypeOf<number>();
      expect(craftUse(myState())).toBe(7);
    });
  });

  it('should resolve $self generator factory', async () => {
    runInInjectionContext(() => {
      const myState = craftUse(
        state('myState', {
          $self: function* () {
            return 99;
          },
        }),
      );

      expectTypeOf(craftUse(myState())).toEqualTypeOf<number>();
      expect(craftUse(myState())).toBe(99);
    });
  });

  it('should work with insertions alongside $self', async () => {
    runInInjectionContext(() => {
      const myState = craftUse(
        state('myState', { $self: 0 }, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        }),
      );

      expectTypeOf(craftUse(myState())).toEqualTypeOf<number>();
      myState.increment();
      expect(craftUse(myState())).toBe(1);
    });
  });

  it('providers are applied to the state factory (generator $self)', () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('state-factory');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    runInInjectionContext(() => {
      craftUse(
        state('counter', {
          $self: function* () {
            return 0;
          },
          providers: [
            provideFnWrapper(
              'Warning: dependency injection here is not type-safe and may fail at runtime',
              trackingWrapper,
            ),
          ],
        }),
      );

      expect(callLog).toEqual(['state-factory']);
    });
  });

  it('providers are applied to insertion methods', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('insertion-method');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    runInInjectionContext(() => {
      const myState = craftUse(
        state(
          'myState',
          {
            $self: 0,
            providers: [
              provideFnWrapper(
                'Warning: dependency injection here is not type-safe and may fail at runtime',
                trackingWrapper,
              ),
            ],
          },
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        ),
      );

      expect(callLog).toEqual([]);
      myState.increment();
      expect(callLog).toEqual(['insertion-method']);
      myState.increment();
      expect(callLog).toEqual(['insertion-method', 'insertion-method']);
    });
  });

  it('providers scoped to one state do not affect a sibling state', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('called');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    runInInjectionContext(() => {
      const withProvider = craftUse(
        state(
          'withProvider',
          {
            $self: 0,
            providers: [
              provideFnWrapper(
                'Warning: dependency injection here is not type-safe and may fail at runtime',
                trackingWrapper,
              ),
            ],
          },
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        ),
      );
      const withoutProvider = craftUse(
        state('withoutProvider', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        }),
      );

      withoutProvider.increment();
      expect(callLog).toEqual([]);

      withProvider.increment();
      expect(callLog).toEqual(['called']);
    });
  });

  it('typing: $self unwraps to the correct state type', async () => {
    runInInjectionContext(() => {
      const plain = craftUse(state('plain', { $self: 'hello' }));
      expectTypeOf(craftUse(plain())).toEqualTypeOf<string>();

      const withSignal = craftUse(state('withSignal', { $self: signal(0) }));
      expectTypeOf(craftUse(withSignal())).toEqualTypeOf<number>();
    });
  });

  it('typing: satisfied BrandedServiceProvider deps are removed from ExtractDeps', async () => {
    const { LocalCounter, provideLocalCounter } = craftService(
      { name: 'LocalCounter', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('value', () => 1);
      },
    );

    if (false) {
      const withoutProviders = craftUse(
        state('withoutProviders', function* () {
          const counter = yield* LocalCounter();
          return counter.value();
        }),
      );
      type WithoutDeps = ExtractDeps<typeof withoutProviders>;
      expectTypeOf<
        'LocalCounter' extends keyof WithoutDeps ? true : false
      >().toEqualTypeOf<true>();

      const withProviders = craftUse(
        state('withProviders', {
          $self: function* () {
            const counter = yield* LocalCounter();
            return counter.value();
          },
          providers: [provideLocalCounter()],
        }),
      );
      type WithDeps = ExtractDeps<typeof withProviders>;
      expectTypeOf<
        'LocalCounter' extends keyof WithDeps ? true : false
      >().toEqualTypeOf<false>();
    }
  });
});
