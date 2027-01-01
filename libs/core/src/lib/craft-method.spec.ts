import { signal } from './host/craft-compat';
import { withProviders } from './with-providers';
import { CraftTestBed } from './host/craft-test-bed';
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';
import { Equal, Expect } from 'test-type';
import type { ExtractDeps } from './branded-component/branded-component';
import { Console } from './browser-boundaries';
import { craftMethod } from './craft-method';
import {
  craftService,
  type GetServiceDependencies,
  onAppStart,
} from './craft-service';
import { provideFnWrapper, type FnWrapper } from './fn-wrapper';
import { craftUse } from './craft-use';
import { craftExpose } from './craft-primitive-gen';
import { injectHostName } from './host-tag';
import { state } from './state';

describe('craftMethod', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('should require an injection context when creating the method', () => {
    class OutsideInjectionContextComponent {
      readonly increment = craftUse(
        craftMethod('increment', this, function* () {
          return 1;
        }),
      );
    }

    expect(() => new OutsideInjectionContextComponent()).toThrow();
  });

  it('should support Browser Boundaries from the this-capturing overload', () => {
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    class CounterComponent {
      readonly counter = signal(0);

      readonly increment = craftUse(
        craftMethod('increment', this, function* (step: number = 1) {
          yield* Console.log('increment');
          this.counter.update((value) => value + step);
          return this.counter();
        }),
      );
    }

    const component = CraftTestBed.runInCraftContext(
      () => new CounterComponent(),
    );
    const increment = component.increment;

    expect(increment(2)).toBe(2);
    expect(component.counter()).toBe(2);
    expect(consoleLogSpy).toHaveBeenCalledOnce();
    expect(consoleLogSpy).toHaveBeenCalledWith(
      'increment',
      expect.objectContaining({
        from: ['method:increment'],
        trace: expect.any(String),
      }),
    );
  });

  it('should support the receiver-based overload when called as an instance method', () => {
    class CounterComponent {
      readonly counter = signal(0);

      readonly increment = craftUse(
        craftMethod(
          'increment',
          function* (this: CounterComponent, step: number = 1) {
            this.counter.update((value) => value + step);
            return this.counter();
          },
        ),
      );
    }

    const component = CraftTestBed.runInCraftContext(
      () => new CounterComponent(),
    );

    expect(component.increment(3)).toBe(3);
    expect(component.counter()).toBe(3);
  });

  it('should keep the this-capturing overload callable after extraction', () => {
    class CounterComponent {
      readonly counter = signal(0);

      readonly increment = craftUse(
        craftMethod('increment', this, function* (step: number = 1) {
          this.counter.update((value) => value + step);
          return this.counter();
        }),
      );
    }

    const component = CraftTestBed.runInCraftContext(
      () => new CounterComponent(),
    );
    const increment = component.increment;

    expect(increment(4)).toBe(4);
    expect(component.counter()).toBe(4);
  });

  it('should compose craftService dependencies through X()', () => {
    const { CounterWorker } = craftService(
      { name: 'CounterWorker', providedIn: 'function' },
      function* () {
        yield* craftExpose(
          'increment',
          (value: number, step: number) => value + step,
        );
      },
    );

    class CounterComponent {
      readonly counter = signal(0);

      readonly increment = craftUse(
        craftMethod('increment', this, function* (step: number = 1) {
          const worker = yield* CounterWorker();
          this.counter.set(worker.increment(this.counter(), step));
          return this.counter();
        }),
      );
    }

    const component = CraftTestBed.runInCraftContext(
      () => new CounterComponent(),
    );

    expect(component.increment(5)).toBe(5);
    expect(component.counter()).toBe(5);
  });

  it('should reject onAppStart(...) inside craftMethod generators', () => {
    class InvalidComponent {
      readonly increment = craftUse(
        craftMethod('increment', this, function* () {
          yield* onAppStart(() => undefined);
        }),
      );
    }

    const component = CraftTestBed.runInCraftContext(
      () => new InvalidComponent(),
    );

    expect(() => component.increment()).toThrow(
      'craftMethod(...) does not support onAppStart(...). Use onAppStart(...) only inside craftService({ appStart: true }, ...) generators.',
    );
  });

  it('should preserve overload types', () => {
    class CounterComponent {
      readonly counter = signal(0);

      readonly increment = craftUse(
        craftMethod('increment', this, function* (step: number) {
          this.counter.update((value) => value + step);
          return this.counter();
        }),
      );

      readonly decrement = craftUse(
        craftMethod(
          'decrement',
          function* (this: CounterComponent, step: number) {
            this.counter.update((value) => value - step);
            return this.counter();
          },
        ),
      );
    }

    const component = CraftTestBed.runInCraftContext(
      () => new CounterComponent(),
    );

    expectTypeOf(component.increment).toMatchTypeOf<(step: number) => number>();
    expectTypeOf(component.decrement).toMatchTypeOf<
      (this: CounterComponent, step: number) => number
    >();
  });

  it('should expose craftMethod dependencies through ExtractDeps', () => {
    const { CounterWorker } = craftService(
      { name: 'CounterWorker', providedIn: 'function' },
      function* () {
        yield* craftExpose(
          'increment',
          (value: number, step: number) => value + step,
        );
      },
    );

    class CounterComponent {
      readonly counter = signal(0);

      readonly increment = craftUse(
        craftMethod('increment', this, function* (step: number = 1) {
          const worker = yield* CounterWorker();
          this.counter.set(worker.increment(this.counter(), step));
          return this.counter();
        }),
      );
    }

    type ExpectedDeps = {
      CounterWorker: GetServiceDependencies<typeof CounterWorker>;
    };
    type _Deps = Expect<
      Equal<ExtractDeps<CounterComponent['increment']>, ExpectedDeps>
    >;
  });
});

describe('craftMethod — object config with providers', () => {
  it('providers are applied when using object config form', () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('method-call');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    CraftTestBed.runInCraftContext(() => {
      const increment = craftUse(
        craftMethod('increment', function* (step: number) {
          return step + 1;
        }).pipe(
          withProviders(() => [
            provideFnWrapper(
              'Warning: dependency injection here is not type-safe and may fail at runtime',
              trackingWrapper,
            ),
          ]),
        ),
      );

      expect(callLog).toEqual([]);
      increment(1);
      expect(callLog).toEqual(['method-call']);
      increment(2);
      expect(callLog).toEqual(['method-call', 'method-call']);
    });
  });

  it('providers scoped to one craftMethod do not affect sibling methods', () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('called');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    CraftTestBed.runInCraftContext(() => {
      const withProvider = craftUse(
        craftMethod('withProvider', function* (x: number) {
          return x;
        }).pipe(
          withProviders(() => [
            provideFnWrapper(
              'Warning: dependency injection here is not type-safe and may fail at runtime',
              trackingWrapper,
            ),
          ]),
        ),
      );
      const withoutProvider = craftUse(
        craftMethod('withoutProvider', function* (x: number) {
          return x;
        }),
      );

      withoutProvider(1);
      expect(callLog).toEqual([]);

      withProvider(1);
      expect(callLog).toEqual(['called']);
    });
  });

  it('typing: a piped provider removes the service it satisfies from the host', () => {
    const { MethodWorker, provideMethodWorker } = craftService(
      { name: 'MethodWorker', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('compute', (x: number) => x * 2);
      },
    );
    const compute = function* (x: number) {
      const worker = yield* MethodWorker();
      return worker.compute(x);
    };
    const { Bare } = craftService(
      { name: 'Bare', providedIn: 'global' },
      function* () {
        yield* craftMethod('compute', compute);
      },
    );
    const { Scoped } = craftService(
      { name: 'Scoped', providedIn: 'global' },
      function* () {
        yield* craftMethod('compute', compute).pipe(
          withProviders(() => [provideMethodWorker()]),
        );
      },
    );
    expectTypeOf<
      keyof GetServiceDependencies<typeof Bare>['dependencies']
    >().toEqualTypeOf<'MethodWorker'>();
    expectTypeOf<
      keyof GetServiceDependencies<typeof Scoped>['dependencies']
    >().toEqualTypeOf<never>();
  });
});

describe('craftMethod — host name', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
  });

  it('runs under the name of the method', () => {
    const { save, draft } = CraftTestBed.runInCraftContext(() => ({
      save: craftUse(craftMethod('save', () => injectHostName())),
      draft: craftUse(
        state('draft', '', function* () {
          yield* craftMethod('clear', () => injectHostName());
        }),
      ),
    }));

    expect(craftUse(save())).toBe('method:save');
    expect(craftUse(draft.clear())).toBe('method:clear');
  });

  it('tells an app-wide function wrapper which method runs', () => {
    const called: string[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        provideFnWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          function* (factory, thisArg, args) {
            called.push(injectHostName());
            return yield* factory.apply(thisArg, args);
          },
        ),
      ],
    });
    const draft = CraftTestBed.runInCraftContext(() =>
      craftUse(
        state('draft', '', function* ({ set }) {
          yield* craftMethod('to', (value: string) => set(value));
        }),
      ),
    );
    // Creating the state went through the wrapper too.
    called.length = 0;

    craftUse(draft.to('edited'));

    expect(called).toEqual(['method:to']);
    expect(craftUse(draft())).toBe('edited');
  });
});
