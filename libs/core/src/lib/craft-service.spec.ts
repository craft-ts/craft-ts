import { inject, CraftToken, signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { state } from './state';
import { Subject } from 'rxjs';
import { Console, ConsoleService } from './browser-boundaries';
import {
  abstract,
  craftService,
  getServiceMetaData,
  onAppStart,
  runServiceAppStart,
  toValue,
} from './craft-service';
import type {
  GetServiceDependencies,
  GetServiceReferenceMeta,
  GetServiceOutput,
  GetServiceTrackingMetadata,
  MaybeSignal,
} from './craft-service';
import { provideFnWrapper, type FnWrapper } from './fn-wrapper';
import type { ExtractDeps } from './branded-component/branded-component';
import { query } from './query';
import { CraftHttpClient } from './craft-http-client';
import { craftUse } from './craft-use';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';
import { craftGen } from './craft-gen';
import { withProviders } from './with-providers';

// todo later ne pas passer d'input et passer une dérivation inject...

describe('craftService', () => {
  it('should enable to create a craftService-like using craftService and inject it.', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should delegate craftGen methods exposed through a service shortcut', () => {
    const { CraftGenUserApi: UserApi } = craftService(
      { name: 'CraftGenUserApi', providedIn: 'global' },
      function* () {
        yield* craftExpose(
          'getUser',
          craftGen(function* (id: string) {
            return { id };
          }),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const user = craftUse(function* () {
        return yield* UserApi.getUser('user-42');
      });

      expect(user).toEqual({ id: 'user-42' });
    });
  });

  it('should expose every named primitive the factory yields, under its name', () => {
    const { DirectUserQuery } = craftService(
      { name: 'DirectUserQuery', providedIn: 'function' },
      function* (inputs: { userId: () => string }) {
        yield* query('userQuery', {
          params: inputs.userId,
          loader: async ({ params }) => ({ id: params }),
        });
      },
    );

    const { UserQueryWithState } = craftService(
      { name: 'UserQueryWithState', providedIn: 'global' },
      function* () {
        yield* query('userQuery', {
          params: () => 'user-1',
          loader: async ({ params }) => ({ id: params }),
        });
        yield* state('refresh', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((value) => value + 1));
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const direct = craftUse(DirectUserQuery({ userId: () => 'user-1' }));
      expect(craftUse(direct.userQuery.status())).toBe('loading');

      const resolved = craftUse(UserQueryWithState());
      expect(craftUse(resolved.userQuery.status())).toBe('loading');
      expect(craftUse(resolved.refresh())).toBe(0);
      resolved.refresh.increment();
      expect(craftUse(resolved.refresh())).toBe(1);
    });
  });

  it('should expose browserBoundary in runtime metadata and preserve literal typing', () => {
    const { BrowserCounter, BROWSER_COUNTER_META_DATA } = craftService(
      {
        name: 'BrowserCounter',
        providedIn: 'global',
        browserBoundary: true,
      },
      function* () {
        yield* state('browserCounter', 0);
      },
    );

    const { DefaultCounter, DEFAULT_COUNTER_META_DATA } = craftService(
      { name: 'DefaultCounter', providedIn: 'global' },
      function* () {
        yield* state('defaultCounter', 0);
      },
    );

    expect(BROWSER_COUNTER_META_DATA.browserBoundary).toBe(true);
    expect(DEFAULT_COUNTER_META_DATA.browserBoundary).toBe(false);
    expect(getServiceMetaData(BrowserCounter).browserBoundary).toBe(true);
    expect(getServiceMetaData(DefaultCounter).browserBoundary).toBe(false);

    expectTypeOf(
      BROWSER_COUNTER_META_DATA.browserBoundary,
    ).toEqualTypeOf<true>();
    expectTypeOf(
      DEFAULT_COUNTER_META_DATA.browserBoundary,
    ).toEqualTypeOf<false>();
    expectTypeOf<
      GetServiceReferenceMeta<typeof BrowserCounter>['browserBoundary']
    >().toEqualTypeOf<true>();
    expectTypeOf<
      GetServiceTrackingMetadata<typeof BrowserCounter>['browserBoundary']
    >().toEqualTypeOf<true>();
  });

  it('should expose appStart in runtime metadata and preserve literal typing', async () => {
    let resolveAppStart!: () => void;
    const waitXTime = new Promise<void>((resolve) => {
      resolveAppStart = resolve;
    });
    const calls: string[] = [];

    const { AppStartCounter, APP_START_COUNTER_META_DATA } = craftService(
      {
        name: 'AppStartCounter',
        providedIn: 'global',
        appStart: true,
      },
      function* () {
        yield* onAppStart(() => {
          calls.push('started');
          return waitXTime;
        });

        yield* craftExpose('state', yield* state('appStartCounter', 0));
      },
    );

    expect(APP_START_COUNTER_META_DATA.appStart).toBe(true);
    expect(getServiceMetaData(AppStartCounter).appStart).toBe(true);
    expectTypeOf(APP_START_COUNTER_META_DATA.appStart).toEqualTypeOf<true>();
    expectTypeOf<
      GetServiceReferenceMeta<typeof AppStartCounter>['appStart']
    >().toEqualTypeOf<true>();
    expectTypeOf<
      GetServiceTrackingMetadata<typeof AppStartCounter>['appStart']
    >().toEqualTypeOf<true>();
    expectTypeOf<
      GetServiceDependencies<typeof AppStartCounter>['appStart']
    >().toEqualTypeOf<true>();

    await CraftTestBed.runInCraftContext(async () => {
      const service = craftUse(AppStartCounter());
      const pendingStart = runServiceAppStart(AppStartCounter, service);

      expect(calls).toEqual(['started']);
      expect(runServiceAppStart(AppStartCounter, service)).toBeUndefined();

      resolveAppStart();
      await pendingStart;
    });
  });

  it('should support generator callbacks in onAppStart and wait for their async result', async () => {
    let resolveAppStart!: () => void;
    const waitForAppStart = new Promise<void>((resolve) => {
      resolveAppStart = resolve;
    });
    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const { AppStartLog } = craftService(
      {
        name: 'AppStartLog',
        providedIn: 'global',
        appStart: true,
      },
      function* () {
        yield* onAppStart(function* () {
          yield* Console.log('This is a log from the appStart callback');
          return waitForAppStart;
        });
      },
    );

    await CraftTestBed.runInCraftContext(async () => {
      const service = craftUse(AppStartLog());
      const pendingStart = runServiceAppStart(AppStartLog, service);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        'This is a log from the appStart callback',
        expect.objectContaining({
          from: ['service:AppStartLog'],
          trace: expect.any(String),
        }),
      );

      resolveAppStart();
      await pendingStart;
    });
  });

  it('feedback-1: it should be allow', () => {
    type User = {
      id: string;
      name: string;
    };
    craftService(
      {
        name: 'ApiService',
        providedIn: 'global',
        appStart: true,
      },
      function* () {
        const userQuery = yield* query('userQuery', {
          method: (emptyPayload: string) => emptyPayload,
          loader: function* () {
            return yield* CraftHttpClient.get(({ response }) => ({
              url: '/api/auth/me',
              success: response<User | undefined>(),
              exceptions: [],
            }));
          },
        });
        yield* onAppStart(() => void userQuery.call('go'));
      },
    );
  });

  it('should track dependencies yielded only inside onAppStart generator callbacks', () => {
    if (false) {
      const { TypedAppStartLog } = craftService(
        {
          name: 'TypedAppStartLog',
          providedIn: 'toProvide',
          appStart: true,
        },
        function* () {
          yield* onAppStart(function* () {
            const consoleService = yield* ConsoleService();

            consoleService.log('typed app start log');

            return undefined;
          });
        },
      );

      type AppStartLogDependencies = GetServiceDependencies<
        typeof TypedAppStartLog
      >;
      type ConsoleDependency =
        AppStartLogDependencies['dependencies']['ConsoleService'];

      expectTypeOf<
        AppStartLogDependencies['providedIn']
      >().toEqualTypeOf<'toProvide'>();
      expectTypeOf<
        AppStartLogDependencies['browserBoundary']
      >().toEqualTypeOf<false>();
      expectTypeOf<AppStartLogDependencies['appStart']>().toEqualTypeOf<true>();
      expectTypeOf<ConsoleDependency['providedIn']>().toEqualTypeOf<'global'>();
      expectTypeOf<
        ConsoleDependency['browserBoundary']
      >().toEqualTypeOf<true>();
      expectTypeOf<ConsoleDependency['appStart']>().toEqualTypeOf<false>();
      expectTypeOf<ConsoleDependency['dependencies']>().toEqualTypeOf<{}>();
    }
  });

  it('should fail at runtime when onAppStart is used without appStart: true', () => {
    const { InvalidAppStart } = craftService(
      { name: 'InvalidAppStart', providedIn: 'global' },
      function* () {
        yield* onAppStart(() => undefined);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(() => craftUse(InvalidAppStart())).toThrow(
        'craftService("InvalidAppStart") used onAppStart(...) without enabling appStart: true.',
      );
    });
  });

  it('should enable to yield another craftService', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        const counter = (yield* Counter()).counter;

        yield* craftExpose(
          'counter',
          Object.assign(counter, {
            incrementTwice: () => {
              counter.increment();
              counter.increment();
            },
          }),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(CounterExtended()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
      counter.incrementTwice();
      expect(craftUse(counter())).toBe(3);
    });
  });

  // todo later oxlint rule to block inject inside craftService
});
describe('scope', () => {
  it('should enable to create a global craftService by passing a name/scope', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should not expose provideCounter for craftService with global scope', () => {
    //@ts-expect-error provideCounter should not be defined for global craftService because it is provided automatically, it should not be possible to provide it manually
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    expect(provideCounter).toBeUndefined();
  });

  // todo global craftService should not expose provideService

  it('should enable to create a global craftService by passing a name/scope', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should enable to create a toProvide craftService by passing a name/scope', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should expose provider config through $provided for a toProvide craftService while keeping public bindings separate', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: {
        $provided: { initialValue: number; step: number };
      }) {
        yield* state(
          'counter',
          inputs.$provided.initialValue,
          function* ({ update }) {
            yield* craftMethod('increment', () =>
              update((value) => value + inputs.$provided.step),
            );
            yield* craftMethod('readStep', () => inputs.$provided.step);
            yield* craftMethod(
              'readProvidedInitialValue',
              () => inputs.$provided.initialValue,
            );
          },
        );
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter({ initialValue: 10, step: 2 })],
    });

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;

      expect(craftUse(counter())).toBe(10);
      expect(craftUse(counter.readStep())).toBe(2);
      expect(craftUse(counter.readProvidedInitialValue())).toBe(10);

      counter.increment();
      expect(craftUse(counter())).toBe(12);
    });
  });

  it('should enable to create a manuallyProvidedAtRoot craftService by passing a name/scope', () => {
    // for services that need to be provided at root but with some specific configuration (like inputs) that make it impossible to provide them with the provideService helper (or for external services like HttpClient)
    // the aim of this scope is to enable to inject it in global services while still exposing a public token for manual root providers
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'manuallyProvidedAtRoot' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should expose provider config through $provided for a manuallyProvidedAtRoot craftService', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'manuallyProvidedAtRoot' },
      function* (inputs: { $provided: { initialValue: number } }) {
        yield* state(
          'counter',
          inputs.$provided.initialValue,
          function* ({ update }) {
            yield* craftMethod('increment', () => update((value) => value + 1));
            yield* craftMethod(
              'readProvidedInitialValue',
              () => inputs.$provided.initialValue,
            );
          },
        );
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter({ initialValue: 7 })],
    });

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      const providedCounter = craftUse(Counter()).counter;

      expect(counter).toBe(providedCounter);
      expect(craftUse(counter())).toBe(7);
      expect(craftUse(counter.readProvidedInitialValue())).toBe(7);
    });
  });

  it('should provide a manuallyProvidedAtRoot craftService through its generated helper', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'manuallyProvidedAtRoot' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should enable to create a function craftService by passing a name/scope (mostly used for reusability and composition/inputs...)', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('creates provider-scoped service instances lazily on first resolution', () => {
    let factoryRuns = 0;
    const { LazyCounter, provideLazyCounter } = craftService(
      { name: 'LazyCounter', providedIn: 'toProvide' },
      function* () {
        factoryRuns++;
        yield* state('counter', 0);
      },
    );

    const providers = provideLazyCounter();
    expect(factoryRuns).toBe(0);

    CraftTestBed.configureTestingModule({ providers: [providers] });
    expect(factoryRuns).toBe(0);

    CraftTestBed.runInCraftContext(() => {
      craftUse(LazyCounter());
      expect(factoryRuns).toBe(1);
      craftUse(LazyCounter());
      expect(factoryRuns).toBe(1);
    });
  });

  it('restricts factory inputs to the service scope', () => {
    const { FunctionService } = craftService(
      { name: 'FunctionService', providedIn: 'function' },
      function* (inputs: { requestId: string }) {
        yield* craftExpose('requestId', inputs.requestId);
      },
    );
    expectTypeOf(
      FunctionService({ requestId: 'request-1' }),
    ).toMatchTypeOf<Generator>();

    if (false) {
      craftService(
        { name: 'FunctionServiceWithProvided', providedIn: 'function' },
        // @ts-expect-error Function services receive all values as call-site inputs.
        function* (inputs: {
          requestId: string;
          $provided: { initialValue: number };
        }) {
          yield* craftExpose('requestId', inputs.requestId);
          yield* craftExpose('initialValue', inputs.$provided.initialValue);
        },
      );
    }

    if (false) {
      // @ts-expect-error Function helper inputs cannot contain the provider-only $provided key.
      FunctionService({
        requestId: 'request-2',
        $provided: { initialValue: 3 },
      });
    }

    if (false) {
      craftService(
        { name: 'GlobalService', providedIn: 'global' },
        // @ts-expect-error A global singleton cannot take call-site factory inputs.
        function* (inputs: { requestId: string }) {
          yield* craftExpose('requestId', inputs.requestId);
        },
      );
    }

    if (false) {
      craftService(
        { name: 'ProvidedService', providedIn: 'toProvide' },
        // @ts-expect-error Provider-scoped services receive configuration through $provided.
        function* (inputs: { requestId: string }) {
          yield* craftExpose('requestId', inputs.requestId);
        },
      );
    }

    if (false) {
      craftService(
        { name: 'ManualRootService', providedIn: 'manuallyProvidedAtRoot' },
        // @ts-expect-error Root-provided services receive configuration through $provided.
        function* (inputs: { requestId: string }) {
          yield* craftExpose('requestId', inputs.requestId);
        },
      );
    }
  });

  it('should allow $provided only on provider-capable scopes', () => {
    if (false) {
      craftService(
        { name: 'Counter', providedIn: 'global' },
        //@ts-expect-error Global services cannot accept factory inputs.
        function* (inputs: { $provided: { initialValue: number } }) {
          yield* state('counter', inputs.$provided.initialValue);
        },
      );
    }

    if (false) {
      craftService(
        { name: 'FunctionCounter', providedIn: 'function' },
        // @ts-expect-error Function-scoped inputs cannot use $provided.
        function* (inputs: {
          initialValue: number;
          $provided: { step: number };
        }) {
          yield* state('counter', inputs.initialValue + inputs.$provided.step);
        },
      );
    }
  });

  it('passes function call-site inputs to the factory', () => {
    const { FunctionService } = craftService(
      { name: 'FunctionService', providedIn: 'function' },
      function* (inputs: { requestId: string; initialValue: number }) {
        yield* craftExpose('requestId', inputs.requestId);
        yield* craftExpose('initialValue', inputs.initialValue);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const service = craftUse(
        FunctionService({
          requestId: 'request-3',
          initialValue: 8,
        }),
      );
      expect(service.requestId).toBe('request-3');
      expect(service.initialValue).toBe(8);
    });
  });

  it('should enable to create an abstract craftService by passing a name/scope', () => {
    interface Counter {
      (): number;
      increment(): void;
    }
    const counterService = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<Counter>(), // todo create abstract helper that just return the type and do nothing else, to be used for abstract craftService
    );
    const { Counter } = counterService;

    expectTypeOf(Counter).toMatchTypeOf<() => Generator>();
    expect(Counter).toBeDefined();

    // An abstract craftService exposes provideCounter so its contract can be
    // implemented inline from a (possibly generator) factory.
    const { provideCounter } = counterService;
    expect(provideCounter).toBeDefined();
  });

  it('should let an abstract craftService provide its contract inline via provideX', () => {
    interface Counter {
      value: number;
    }
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<Counter>(),
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter(() => ({ value: 42 }))],
    });

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Counter())).toEqual({ value: 42 });
    });
  });

  it('should resolve services yielded inside an abstract provideX generator factory', () => {
    const { Seed } = craftService(
      { name: 'Seed', providedIn: 'global' },
      function* () {
        yield* craftExpose('base', 10);
      },
    );
    const { Score, provideScore } = craftService(
      { name: 'Score', providedIn: 'abstract' },
      abstract<{ total: number }>(),
    );

    CraftTestBed.configureTestingModule({
      providers: [
        provideScore(function* () {
          const seed = yield* Seed();
          return { total: seed.base + 5 };
        }),
      ],
    });

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Score())).toEqual({ total: 15 });
    });
  });

  it('should expose X on an abstract craftService so its contract can be composed into another craftService', () => {
    const { provideUser, User } = craftService(
      { name: 'User', providedIn: 'abstract' },
      abstract<{ name: string }>(),
    );

    const { Greeting, provideGreeting } = craftService(
      { name: 'Greeting', providedIn: 'toProvide' },
      function* () {
        const user = yield* User();
        yield* craftExpose('hello', `Hi ${user.name}`);
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideUser(() => ({ name: 'Ada' })), provideGreeting()],
    });

    CraftTestBed.runInCraftContext(() => {
      expect(craftUse(Greeting())).toEqual({ hello: 'Hi Ada' });
    });
  });

  it('should enable to create a craftService from an abstract craftService through requirement (It should provide the implementation craftService and abstract craftService)', () => {
    const { Counter, CounterRequirement } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<{
        counter: { (): number; increment(): void };
      }>(),
    );

    // todo CounterRequirement should only be exposed when scope: 'abstract' is set

    // todo when creating from requirement: CounterRequirement it should not be possible to create a global (to force to provide it ?) non
    const { CounterImpl, provideCounterImpl } = craftService(
      {
        name: 'CounterImpl',
        providedIn: 'toProvide',
        requirement: CounterRequirement,
      },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    // todo provideCounterImpl should provide CounterImpl and the source of CounterRequirement

    CraftTestBed.configureTestingModule({
      providers: [provideCounterImpl()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);

      const counterImpl = craftUse(CounterImpl()).counter;
      expect(craftUse(counterImpl())).toBe(1);
    });
  });

  it('should enable to create a craftService from craftRequirement inline', () => {
    interface Counter {
      counter: { (): number; increment(): void };
    }

    const { CounterRequirement } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<Counter>(),
    );
    const { CounterImpl, provideCounterImpl } = craftService(
      {
        name: 'CounterImpl',
        providedIn: 'toProvide',
        requirement: CounterRequirement,
      },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounterImpl()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counterImpl = craftUse(CounterImpl()).counter;
      expect(craftUse(counterImpl())).toBe(0);
      counterImpl.increment();
      expect(craftUse(counterImpl())).toBe(1);
    });
  });

  it('should allow a named abstract service with an interface contract', () => {
    interface Counter {
      increment(): void;
    }

    const { CounterRequirement } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<Counter>(),
    );
    const increment = vi.fn();
    const { CounterImpl, provideCounterImpl } = craftService(
      {
        name: 'CounterImpl',
        providedIn: 'toProvide',
        requirement: CounterRequirement,
      },
      function* () {
        yield* craftExpose('increment', increment);
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounterImpl()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counterImpl = craftUse(CounterImpl());
      counterImpl.increment();
      expect(increment).toHaveBeenCalledTimes(1);
    });
  });

  it('should expose an abstract helper that resolves to its concrete implementation', () => {
    interface Counter {
      counter: { (): number; increment(): void };
    }

    const { Counter, CounterRequirement } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<Counter>(),
    );
    const { CounterImpl, provideCounterImpl } = craftService(
      {
        name: 'CounterImpl',
        providedIn: 'toProvide',
        requirement: CounterRequirement,
      },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounterImpl()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counterImpl = craftUse(CounterImpl()).counter;
      const counter = craftUse(Counter()).counter;

      expect(counter).toBe(counterImpl);
      counter.increment();
      expect(craftUse(counterImpl())).toBe(1);
    });
  });

  it('should not enable to create a global craftService from an abstract craftService', () => {
    const { CounterRequirement } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<{
        counter: { (): number; increment(): void };
      }>(),
    );

    craftService(
      {
        name: 'CounterImpl',
        providedIn: 'global',
        //@ts-expect-error it should not be possible to create a global craftService from an abstract craftService, it should force to provide an implementation
        requirement: CounterRequirement,
      },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );
  });

  it('should not enable to create a craftService implementation from an abstract craftService if the requirement is not satisfied', () => {
    const { CounterRequirement } = craftService(
      { name: 'Counter', providedIn: 'abstract' },
      abstract<{
        counter: { (): number; increment(): void };
      }>(),
    );

    craftService(
      {
        name: 'CounterImpl',
        providedIn: 'global',
        //@ts-expect-error it should not be possible to create a craftService if the requirement is not satisfied,
        requirement: CounterRequirement,
      },
      function* () {
        yield* state('counter', 0);
      },
    );
  });

  it('should not enable to create a global craftService from craftRequirement inline', () => {
    if (false) {
      craftService(
        {
          name: 'CounterImpl',
          providedIn: 'global',
          //@ts-expect-error it should not be possible to create a global craftService from craftRequirement, it should force to provide an implementation
          requirement: abstract<{
            increment(): void;
          }>(),
        },
        function* () {
          yield* craftExpose('increment', () => undefined);
        },
      );
    }
  });

  it('should not enable to create a craftService from craftRequirement inline if the contract is not satisfied', () => {
    if (false) {
      craftService(
        {
          name: 'CounterImpl',
          providedIn: 'toProvide',
          //@ts-expect-error it should not be possible to create a craftService if the craftRequirement contract is not satisfied
          requirement: abstract<{
            increment(): void;
          }>(),
        },
        function* () {
          yield* state('counter', 0);
        },
      );
    }
  });

  it('should not enable to create a global craftService that depends on a toProvide craftService', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    //@ts-expect-error it should not be possible to create a global craftService that depends on a toProvide craftService because the dependency cannot be resolved, it should force to provide the craftService in the test or use manuallyProvidedAtRoot for the craftService that need to be yield in a global craftService
    craftService({ name: 'GlobalCounter', providedIn: 'global' }, function* () {
      const counter = (yield* Counter()).counter;
      yield* craftExpose('counter', counter);
    });
  });

  it('should enable to create a global craftService that depends on a manuallyProvidedAtRoot craftService', () => {
    const { provideCounter, Counter } = craftService(
      { name: 'Counter', providedIn: 'manuallyProvidedAtRoot' },
      function* () {
        yield* state('counter', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
        });
      },
    );

    const { GlobalCounter } = craftService(
      { name: 'GlobalCounter', providedIn: 'global' },
      function* () {
        const counter = (yield* Counter()).counter;
        yield* craftExpose('counter', counter);
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter()],
    });

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(GlobalCounter()).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });
});

describe('injectService should enable to binding inputs', () => {
  it('should keep $provided private from inject helpers and preserve the provider value at runtime', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: {
        $provided: { initialValue: number; step: number };
      }) {
        yield* state(
          'counter',
          inputs.$provided.initialValue,
          function* ({ update }) {
            yield* craftMethod('increment', () =>
              update((value) => value + inputs.$provided.step),
            );
          },
        );
      },
    );

    CraftTestBed.configureTestingModule({
      providers: [provideCounter({ initialValue: 10, step: 2 })],
    });

    if (false) {
      craftUse(
        // @ts-expect-error Provider-scoped services don't accept call-site inputs.
        Counter({ initialValue: 99, step: 3 }),
      ).counter;
    }

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(Counter()).counter;

      expect(craftUse(counter())).toBe(10);
      counter.increment();
      expect(craftUse(counter())).toBe(12);
    });
  });

  it('should enable to bind a signal input', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      // ! inputs can only be set in the first params

      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      // todo make a test that force to pass an input, and if it's not passed, throw an error
      const counter = craftUse(Counter({ initialValue: 0 })).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should enable to bind an optional signal input and not bind an optional input', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      // ! inputs can only be set in the first params

      function* (inputs: {
        initialValue: MaybeSignal<number>;
        optionalProperty1?: MaybeSignal<number>;
        optionalProperty2?: MaybeSignal<number>;
      }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(
        Counter({ initialValue: 0, optionalProperty1: 0 }),
      ).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should enable to bind a signal input', () => {
    // todoBefore mettre inputs/method ? pour simpliéfier le binding ? et permet de rajouter un provide plus tard
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      // ! inputs can only be set in the first params

      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const initialValue = signal(0);
      // todo make a test that force to pass an input, and if it's not passed, throw an error
      const counter = craftUse(Counter({ initialValue })).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });
  });

  it('should return a string as an error "Inputs Error, xxx is not provided" if an input is not provided', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      // ! inputs can only be set in the first params

      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(() => craftUse(Counter()).counter).toThrow(
        'Inputs Error, initialValue is not provided',
      );
    });
  });
  it('should provide a string token to say that the input is already provided', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      // ! inputs can only be set in the first params

      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const initialValue = signal(0);
      // todo make a test that force to pass an input, and if it's not passed, throw an error
      const counter = craftUse(Counter({ initialValue })).counter;
      expect(craftUse(counter())).toBe(0);
      counter.increment();
      expect(craftUse(counter())).toBe(1);
    });

    CraftTestBed.runInCraftContext(() => {
      // todo make a test that force to pass an input, and if it's not passed, throw an error
      expect(() =>
        craftUse(
          Counter({
            initialValue: 'Provided elsewhere #warn-check-docs:inputs',
          }),
        ),
      ).toThrow('Inputs Error, initialValue is not provided');
    });
  });
});

// todoBefore generatrice aussi
describe('service should enable to binding inputs', () => {
  it('should keep $provided private from yield helpers', () => {
    const { Counter, provideCounter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: {
        $provided: { initialValue: number; step: number };
      }) {
        yield* state(
          'counter',
          inputs.$provided.initialValue,
          function* ({ update }) {
            yield* craftMethod('increment', () =>
              update((value) => value + inputs.$provided.step),
            );
          },
        );
      },
    );

    const { CounterExtended, provideCounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'toProvide' },
      function* () {
        const counter = (yield* Counter()).counter;

        yield* craftExpose('read', () => craftUse(counter()));
        yield* craftExpose('increment', () => counter.increment());
      },
    );

    if (false) {
      craftUse(
        // @ts-expect-error Provider-scoped services don't accept call-site inputs.
        Counter({ initialValue: 99, step: 3 }),
      ).counter;
    }

    CraftTestBed.configureTestingModule({
      providers: [
        provideCounter({ initialValue: 10, step: 2 }),
        provideCounterExtended(),
      ],
    });

    CraftTestBed.runInCraftContext(() => {
      const counterExtended = craftUse(CounterExtended());

      expect(counterExtended.read()).toBe(10);
      counterExtended.increment();
      expect(counterExtended.read()).toBe(12);
    });
  });

  it('should enable to bind a raw input', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        const counter = (yield* Counter({ initialValue: 10 })).counter;

        yield* craftExpose(
          'counter',
          Object.assign(counter, {
            incrementTwice: () => {
              counter.increment();
              counter.increment();
            },
          }),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(CounterExtended()).counter;
      expect(craftUse(counter())).toBe(10);
      counter.increment();
      expect(craftUse(counter())).toBe(11);
      counter.incrementTwice();
      expect(craftUse(counter())).toBe(13);
    });
  });

  it('should enable to bind a signal input', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        const counter = (yield* Counter({ initialValue: signal(10) })).counter;

        yield* craftExpose(
          'counter',
          Object.assign(counter, {
            incrementTwice: () => {
              counter.increment();
              counter.increment();
            },
          }),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(CounterExtended()).counter;
      expect(craftUse(counter())).toBe(10);
      counter.increment();
      expect(craftUse(counter())).toBe(11);
      counter.incrementTwice();
      expect(craftUse(counter())).toBe(13);
    });
  });

  it('should enable to bind an optional input and not bind an optional input', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: {
        initialValue: MaybeSignal<number>;
        optionalProperty1?: MaybeSignal<number>;
        optionalProperty2?: MaybeSignal<number>;
      }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        const counter = (yield* Counter({
          initialValue: signal(10),
          optionalProperty1: signal(20),
        })).counter;

        yield* craftExpose(
          'counter',
          Object.assign(counter, {
            incrementTwice: () => {
              counter.increment();
              counter.increment();
            },
          }),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counter = craftUse(CounterExtended()).counter;
      expect(craftUse(counter())).toBe(10);
      counter.increment();
      expect(craftUse(counter())).toBe(11);
      counter.incrementTwice();
      expect(craftUse(counter())).toBe(13);
    });
  });

  it('should return a string as an error "Inputs Error, xxx is not provided" if an input is not provided or blocks the yield', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        yield* craftExpose('counter', (yield* Counter()).counter);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(() => craftUse(CounterExtended())).toThrow(
        'Inputs Error, initialValue is not provided',
      );
    });
  });
  it('should provide a string token to say that the input is already provided', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        const counter1 = (yield* Counter({ initialValue: signal(10) })).counter;
        // todobefore it is possible to yield the same craftService twice ?
        const counter2 = (yield* Counter({
          initialValue: 'Provided elsewhere #warn-check-docs:inputs',
        })).counter;

        yield* craftExpose(
          'counter',
          Object.assign(counter1, {
            incrementTwice: () => {
              counter1.increment();
              counter1.increment();
            },
            counter2,
          }),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      expect(() => craftUse(CounterExtended())).toThrow(
        'Inputs Error, initialValue is not provided',
      );
    });
  });

  it('should enable to yield a craftService with the scope function several times that will generate different instances', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        const counter1 = (yield* Counter({
          initialValue: signal(10),
        })).counter;
        const counter2 = (yield* Counter({
          initialValue: signal(20),
        })).counter;

        yield* craftExpose('counter1', counter1);
        yield* craftExpose('counter2', counter2);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counterHandler = craftUse(CounterExtended());
      expect(craftUse(counterHandler.counter1())).toBe(10);
      counterHandler.counter1.increment();
      expect(craftUse(counterHandler.counter1())).toBe(11);
      expect(craftUse(counterHandler.counter2())).toBe(20);
      counterHandler.counter2.increment();
      expect(craftUse(counterHandler.counter2())).toBe(21);
    });
  });
});

describe('injectService/Service should expose an optional parameter that can be used to only expose what is needed and yield* dep must be used to declare non exposed fields. “Any dependency that is used but not exposed must be yielded (with yield*) in order to be counted.”', () => {
  it('should expose only the members the selector picks', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        const counter = yield* state('counter', 10, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
          yield* craftMethod('decrement', () => update((v) => v - 1));
        });
        yield* craftExpose('increment', counter.increment);
        yield* craftExpose('decrement', counter.decrement);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counterHandler = craftUse(
        Counter({}, ({ counter, increment }) => ({
          counter,
          increment,
        })),
      );

      //@ts-expect-error decrement should not be accessible because it is not exposed
      expect(counterHandler.decrement).toBeUndefined();

      expect('decrement' in counterHandler).toBe(false);
      expect(craftUse(counterHandler.counter())).toBe(10);
      counterHandler.increment();
      expect(craftUse(counterHandler.counter())).toBe(11);
    });
  });

  it('should enable to track hidden dependencies when using Counter', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'global' },
      function* () {
        const counter = craftUse(
          state('counter', 10, function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          }),
        );

        yield* craftExpose('state', counter);
        yield* craftExpose('increment', counter.increment);
        yield* craftExpose('decrement', counter.decrement);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const triggerDecrementObservable = new Subject<void>();
      const counterHandler = craftUse(
        Counter({}, function* ({ state, increment, decrement }) {
          const decrementRef = yield* decrement();
          triggerDecrementObservable.subscribe(() => decrementRef());

          return {
            state,
            increment,
          };
        }),
      );

      //@ts-expect-error decrement should not be accessible because it is not exposed
      expect(counterHandler.decrement).toBeUndefined();

      expect('decrement' in counterHandler).toBe(false);
      expect(craftUse(counterHandler.state())).toBe(10);
      counterHandler.increment();
      expect(craftUse(counterHandler.state())).toBe(11);
      triggerDecrementObservable.next();
      expect(craftUse(counterHandler.state())).toBe(10);
    });
  });

  it('should enable to track hidden dependencies from Service', () => {
    const triggerDecrementObservable = new Subject<void>();

    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        const counter = craftUse(
          state(
            'counter',
            toValue(inputs.initialValue),
            function* ({ update }) {
              yield* craftMethod('increment', () => update((v) => v + 1));
              yield* craftMethod('decrement', () => update((v) => v - 1));
            },
          ),
        );

        yield* craftExpose('state', counter);
        yield* craftExpose('increment', counter.increment);
        yield* craftExpose('decrement', counter.decrement);
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'global' },
      function* () {
        yield* craftExpose(
          'counter',
          yield* Counter(
            {
              initialValue: signal(10),
            },
            function* ({ state, increment, decrement }) {
              const decrementRef = yield* decrement();
              triggerDecrementObservable.subscribe(() => decrementRef());

              return {
                state,
                increment,
              };
            },
          ),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const counterHandler = craftUse(CounterExtended()).counter;

      //@ts-expect-error decrement should not be accessible because it is not exposed
      expect(counterHandler.decrement).toBeUndefined();

      expect('decrement' in counterHandler).toBe(false);
      expect(craftUse(counterHandler.state())).toBe(10);
      counterHandler.increment();
      expect(craftUse(counterHandler.state())).toBe(11);
      triggerDecrementObservable.next();
      expect(craftUse(counterHandler.state())).toBe(10);
    });
  });

  it('should enable  single-property shortcuts to return a derived property', async () => {
    type User = {
      id: string;
      name: string;
    };

    const users = signal<User[]>([{ id: '1', name: 'Romain' }]);

    const { SinglePropertyShortcutApi } = craftService(
      { name: 'SinglePropertyShortcutApi', providedIn: 'global' },
      function* () {
        yield* craftExpose('users', users);
        yield* craftExpose('updateItem', async (updatedUser: User) => {
          users.set(
            users().map((user) =>
              user.id === updatedUser.id ? updatedUser : user,
            ),
          );
          return updatedUser;
        });
      },
    );

    const { SinglePropertyShortcutConsumer } = craftService(
      { name: 'SinglePropertyShortcutConsumer', providedIn: 'global' },
      function* () {
        // Called, the shortcut would run the method: exposing it is craftExpose.
        const updateItem = yield* craftExpose(
          'updateItem',
          SinglePropertyShortcutApi.updateItem,
        );

        expectTypeOf(updateItem).toEqualTypeOf<
          GetServiceOutput<typeof SinglePropertyShortcutApi>['updateItem']
        >();
      },
    );

    expect(getServiceMetaData(SinglePropertyShortcutApi.updateItem).name).toBe(
      'SinglePropertyShortcutApi',
    );

    type ConsumerDependencies = GetServiceDependencies<
      typeof SinglePropertyShortcutConsumer
    >;

    expectTypeOf<ConsumerDependencies>().toEqualTypeOf<{
      providedIn: 'global';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        SinglePropertyShortcutApi: {
          providedIn: 'global';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
          derivedPropertiesUsed: {
            updateItem: GetServiceOutput<
              typeof SinglePropertyShortcutApi
            >['updateItem'];
          };
          derivedPropertiesExposed: {
            updateItem: GetServiceOutput<
              typeof SinglePropertyShortcutApi
            >['updateItem'];
          };
        };
      };
    }>();

    await CraftTestBed.runInCraftContext(async () => {
      const consumer = craftUse(SinglePropertyShortcutConsumer());

      await expect(
        consumer.updateItem({ id: '1', name: 'Geffrault' }),
      ).resolves.toEqual({ id: '1', name: 'Geffrault' });
      expect(users()).toEqual([{ id: '1', name: 'Geffrault' }]);
    });
  });

  it('should enable  method shortcuts to call a derived method directly when the service has no public inputs', async () => {
    type User = {
      id: string;
      name: string;
    };

    const users = signal<User[]>([{ id: '1', name: 'Romain' }]);

    const { DirectMethodShortcutApi } = craftService(
      { name: 'DirectMethodShortcutApi', providedIn: 'global' },
      function* () {
        yield* craftExpose('updateItem', async (updatedUser: User) => {
          users.set(
            users().map((user) =>
              user.id === updatedUser.id ? updatedUser : user,
            ),
          );
          return updatedUser;
        });
      },
    );

    const { DirectMethodShortcutConsumer } = craftService(
      { name: 'DirectMethodShortcutConsumer', providedIn: 'global' },
      function* () {
        const result = yield* DirectMethodShortcutApi.updateItem({
          id: '1',
          name: 'Geffrault',
        });

        expectTypeOf(result).toEqualTypeOf<
          ReturnType<
            GetServiceOutput<typeof DirectMethodShortcutApi>['updateItem']
          >
        >();

        yield* craftExpose('result', result);
      },
    );

    type ConsumerDependencies = GetServiceDependencies<
      typeof DirectMethodShortcutConsumer
    >;

    expectTypeOf<ConsumerDependencies>().toEqualTypeOf<{
      providedIn: 'global';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        DirectMethodShortcutApi: {
          providedIn: 'global';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
          derivedPropertiesUsed: {
            updateItem: GetServiceOutput<
              typeof DirectMethodShortcutApi
            >['updateItem'];
          };
          derivedPropertiesExposed: {
            updateItem: GetServiceOutput<
              typeof DirectMethodShortcutApi
            >['updateItem'];
          };
        };
      };
    }>();

    await CraftTestBed.runInCraftContext(async () => {
      await expect(
        craftUse(DirectMethodShortcutConsumer()).result,
      ).resolves.toEqual({
        id: '1',
        name: 'Geffrault',
      });
      expect(users()).toEqual([{ id: '1', name: 'Geffrault' }]);
    });
  });

  it('should pass bindings to  single-property shortcuts', () => {
    const calls: number[] = [];

    const { InputShortcutCounter } = craftService(
      { name: 'InputShortcutCounter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* craftExpose('increment', () =>
          calls.push(toValue(inputs.initialValue) + 1),
        );
      },
    );

    const { InputShortcutCounterConsumer } = craftService(
      { name: 'InputShortcutCounterConsumer', providedIn: 'global' },
      function* () {
        // The bindings pick the instance, and the call runs its method.
        const count = yield* InputShortcutCounter.increment({
          initialValue: signal(10),
        });

        expectTypeOf(count).toEqualTypeOf<number>();
      },
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(InputShortcutCounterConsumer());

      expect(calls).toEqual([11]);
    });
  });

  it('should enable inject single-property shortcuts to return a derived property', async () => {
    type User = {
      id: string;
      name: string;
    };

    const users = signal<User[]>([{ id: '1', name: 'Romain' }]);

    const { SinglePropertyShortcutInjectApi } = craftService(
      { name: 'SinglePropertyShortcutInjectApi', providedIn: 'global' },
      function* () {
        yield* craftExpose('users', users);
        yield* craftExpose('updateItem', async (updatedUser: User) => {
          users.set(
            users().map((user) =>
              user.id === updatedUser.id ? updatedUser : user,
            ),
          );
          return updatedUser;
        });
      },
    );

    expect(
      getServiceMetaData(SinglePropertyShortcutInjectApi.updateItem).name,
    ).toBe('SinglePropertyShortcutInjectApi');

    type ShortcutDependencies = GetServiceDependencies<
      typeof SinglePropertyShortcutInjectApi.updateItem
    >;

    expectTypeOf<ShortcutDependencies>().toEqualTypeOf<{
      providedIn: 'global';
      browserBoundary: false;
      appStart: false;
      dependencies: {};
      derivedPropertiesUsed: {
        updateItem: GetServiceOutput<
          typeof SinglePropertyShortcutInjectApi
        >['updateItem'];
      };
      derivedPropertiesExposed: {
        updateItem: GetServiceOutput<
          typeof SinglePropertyShortcutInjectApi
        >['updateItem'];
      };
    }>();

    await CraftTestBed.runInCraftContext(async () => {
      const updateItem = craftUse(
        craftExpose('updateItem', SinglePropertyShortcutInjectApi.updateItem),
      );

      expectTypeOf(updateItem).toEqualTypeOf<
        GetServiceOutput<typeof SinglePropertyShortcutInjectApi>['updateItem']
      >();

      await expect(updateItem({ id: '1', name: 'Geffrault' })).resolves.toEqual(
        { id: '1', name: 'Geffrault' },
      );
      expect(users()).toEqual([{ id: '1', name: 'Geffrault' }]);
    });
  });

  it('should enable inject method shortcuts to call a derived method directly when the service has no public inputs', async () => {
    type User = {
      id: string;
      name: string;
    };

    const users = signal<User[]>([{ id: '1', name: 'Romain' }]);

    const { DirectMethodShortcutInjectApi } = craftService(
      { name: 'DirectMethodShortcutInjectApi', providedIn: 'global' },
      function* () {
        yield* craftExpose('updateItem', async (updatedUser: User) => {
          users.set(
            users().map((user) =>
              user.id === updatedUser.id ? updatedUser : user,
            ),
          );
          return updatedUser;
        });
      },
    );

    type ShortcutDependencies = GetServiceDependencies<
      typeof DirectMethodShortcutInjectApi.updateItem
    >;

    expectTypeOf<ShortcutDependencies>().toEqualTypeOf<{
      providedIn: 'global';
      browserBoundary: false;
      appStart: false;
      dependencies: {};
      derivedPropertiesUsed: {
        updateItem: GetServiceOutput<
          typeof DirectMethodShortcutInjectApi
        >['updateItem'];
      };
      derivedPropertiesExposed: {
        updateItem: GetServiceOutput<
          typeof DirectMethodShortcutInjectApi
        >['updateItem'];
      };
    }>();

    await CraftTestBed.runInCraftContext(async () => {
      const result = craftUse(
        DirectMethodShortcutInjectApi.updateItem({
          id: '1',
          name: 'Geffrault',
        }),
      );

      expectTypeOf(result).toEqualTypeOf<
        ReturnType<
          GetServiceOutput<typeof DirectMethodShortcutInjectApi>['updateItem']
        >
      >();

      await expect(result).resolves.toEqual({ id: '1', name: 'Geffrault' });
      expect(users()).toEqual([{ id: '1', name: 'Geffrault' }]);
    });
  });

  it('should pass bindings to inject single-property shortcuts', () => {
    const calls: number[] = [];

    const { InputShortcutCounterInject } = craftService(
      { name: 'InputShortcutCounterInject', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* craftExpose('increment', () =>
          calls.push(toValue(inputs.initialValue) + 1),
        );
      },
    );

    CraftTestBed.runInCraftContext(() => {
      // The bindings pick the instance, and the call runs its method.
      const count = craftUse(
        InputShortcutCounterInject.increment({
          initialValue: signal(10),
        }),
      );

      expectTypeOf(count).toEqualTypeOf<number>();
      expect(calls).toEqual([11]);
    });
  });

  it('should enable inject nested-property shortcuts', () => {
    const isLoading = signal(false);

    const { NestedPropShortcutService } = craftService(
      { name: 'NestedPropShortcutService', providedIn: 'global' },
      function* () {
        yield* craftExpose('userQuery', {
          isLoading,
          data: signal<string | null>(null),
        });
      },
    );

    type ShortcutDependencies = GetServiceDependencies<
      typeof NestedPropShortcutService.userQuery.isLoading
    >;

    expectTypeOf<ShortcutDependencies>().toEqualTypeOf<{
      providedIn: 'global';
      browserBoundary: false;
      appStart: false;
      dependencies: {};
      derivedPropertiesUsed: {
        userQuery: { isLoading: typeof isLoading };
      };
      derivedPropertiesExposed: {
        userQuery: { isLoading: typeof isLoading };
      };
    }>();

    CraftTestBed.runInCraftContext(() => {
      const result = craftUse(NestedPropShortcutService.userQuery.isLoading());
      expectTypeOf(result).toMatchTypeOf<typeof isLoading>();
      expect(result).toBe(isLoading);
    });
  });

  it('should enable  nested-property shortcuts', () => {
    const isLoading = signal(false);

    const { NestedPropApi } = craftService(
      { name: 'NestedPropApi', providedIn: 'global' },
      function* () {
        yield* craftExpose('userQuery', {
          isLoading,
          data: signal<string | null>(null),
        });
      },
    );

    const { NestedPropConsumer } = craftService(
      { name: 'NestedPropConsumer', providedIn: 'global' },
      function* () {
        // Yielded on its own, the nested member is exposed as `isLoading`.
        yield* NestedPropApi.userQuery.isLoading();
      },
    );

    type ConsumerDependencies = GetServiceDependencies<
      typeof NestedPropConsumer
    >;

    expectTypeOf<ConsumerDependencies>().toEqualTypeOf<{
      providedIn: 'global';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        NestedPropApi: {
          providedIn: 'global';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
          derivedPropertiesUsed: {
            userQuery: { isLoading: typeof isLoading };
          };
          derivedPropertiesExposed: {
            userQuery: { isLoading: typeof isLoading };
          };
        };
      };
    }>();

    CraftTestBed.runInCraftContext(() => {
      const consumer = craftUse(NestedPropConsumer());
      expect(consumer.isLoading).toBe(isLoading);
    });
  });

  it('should require OmitInputs for no-arg property shortcuts when service has public inputs', () => {
    const { OmitInputsInjectCounter } = craftService(
      { name: 'OmitInputsInjectCounter', providedIn: 'function' },
      function* (inputs: { initialValue?: MaybeSignal<number> }) {
        yield* craftExpose('count', toValue(inputs.initialValue) ?? 0);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const count = craftUse(OmitInputsInjectCounter.OmitInputs.count());
      expectTypeOf(count).toEqualTypeOf<number>();
      expect(count).toBe(0);

      const countWithBindings = craftUse(
        OmitInputsInjectCounter.count({
          initialValue: signal(5),
        }),
      );
      expectTypeOf(countWithBindings).toEqualTypeOf<number>();
      expect(countWithBindings).toBe(5);

      // @ts-expect-error: no-arg without OmitInputs is a type error
      OmitInputsInjectCounter.count();
    });
  });

  it('should require OmitInputs for no-arg property shortcuts when  service has public inputs', () => {
    const { OmitInputsYieldCounter } = craftService(
      { name: 'OmitInputsYieldCounter', providedIn: 'function' },
      function* (inputs: { initialValue?: MaybeSignal<number> }) {
        yield* craftExpose('count', toValue(inputs.initialValue) ?? 0);
      },
    );

    const { OmitInputsYieldConsumer } = craftService(
      { name: 'OmitInputsYieldConsumer', providedIn: 'global' },
      function* () {
        const count = yield* OmitInputsYieldCounter.OmitInputs.count();
        expectTypeOf(count).toEqualTypeOf<number>();
      },
    );

    // @ts-expect-error: no-arg without OmitInputs is a type error
    OmitInputsYieldCounter.count();

    CraftTestBed.runInCraftContext(() => {
      const consumer = craftUse(OmitInputsYieldConsumer());
      expect(consumer.count).toBe(0);
    });
  });

  it('should enable combined OmitInputs and nested shortcuts', () => {
    const isLoading = signal(true);

    const { OmitInputsNestedService } = craftService(
      { name: 'OmitInputsNestedService', providedIn: 'function' },
      function* (inputs: { userId?: string }) {
        yield* craftExpose('userQuery', {
          isLoading,
          userId: inputs.userId ?? 'default',
        });
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const result = craftUse(
        OmitInputsNestedService.OmitInputs.userQuery.isLoading(),
      );
      expectTypeOf(result).toMatchTypeOf<typeof isLoading>();
      expect(result).toBe(isLoading);
    });
  });
});

describe('typing can track all dependencies (direct and child dependencies)', () => {
  it('should enable to track Counter global scope', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          },
        );
      },
    );

    type CounterDependencies = GetServiceDependencies<typeof Counter>;

    expectTypeOf<CounterDependencies>().toEqualTypeOf<{
      providedIn: 'function';
      browserBoundary: false;
      appStart: false;
      dependencies: {};
    }>();
  });

  it('should enable to track Counter scope', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: { $provided: { initialValue: MaybeSignal<number> } }) {
        yield* state(
          'counter',
          toValue(inputs.$provided.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          },
        );
      },
    );

    type CounterDependencies = GetServiceDependencies<typeof Counter>;

    expectTypeOf<CounterDependencies>().toEqualTypeOf<{
      providedIn: 'toProvide';
      providerNeedsArgument: true;
      browserBoundary: false;
      appStart: false;
      dependencies: {};
    }>();
  });

  it('should preserve browserBoundary on a dependency node', () => {
    const { BrowserStorage } = craftService(
      {
        name: 'BrowserStorage',
        providedIn: 'global',
        browserBoundary: true,
      },
      function* () {
        yield* craftExpose('read', () => localStorage.getItem('key'));
      },
    );

    const { StorageConsumer } = craftService(
      { name: 'StorageConsumer', providedIn: 'global' },
      function* () {
        const storage = yield* BrowserStorage();

        yield* craftExpose('read', () => storage.read());
      },
    );

    type StorageConsumerDependencies = GetServiceDependencies<
      typeof StorageConsumer
    >;

    expectTypeOf<StorageConsumerDependencies>().toEqualTypeOf<{
      providedIn: 'global';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        BrowserStorage: {
          providedIn: 'global';
          browserBoundary: true;
          appStart: false;
          dependencies: {};
        };
      };
    }>();
  });

  it('should enable to track CounterExtended dependencies', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: { $provided: { initialValue: MaybeSignal<number> } }) {
        yield* state(
          'counter',
          toValue(inputs.$provided.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'toProvide' },
      function* () {
        const partialCounter = (yield* Counter()).counter;

        yield* craftExpose('partialCounter', partialCounter);
      },
    );

    type CounterDependencies = GetServiceDependencies<typeof CounterExtended>;

    expectTypeOf<CounterDependencies>().toEqualTypeOf<{
      providedIn: 'toProvide';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        Counter: {
          providerNeedsArgument: true;
          providedIn: 'toProvide';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
        };
      };
    }>();
  });

  it('should enable to track dependencies of a Service', () => {
    const { ManuallyProvidedAtRoot1 } = craftService(
      { name: 'ManuallyProvidedAtRoot1', providedIn: 'manuallyProvidedAtRoot' },
      function* () {
        yield* state('manuallyProvidedAtRoot1', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
          yield* craftMethod('decrement', () => update((v) => v - 1));
        });
      },
    );

    type ManuallyProvidedAtRoot1Dependencies = GetServiceDependencies<
      typeof ManuallyProvidedAtRoot1
    >;

    expectTypeOf<ManuallyProvidedAtRoot1Dependencies>().toEqualTypeOf<{
      providedIn: 'manuallyProvidedAtRoot';
      browserBoundary: false;
      appStart: false;
      dependencies: {};
    }>();
  });

  it('should enable to track child dependencies of CounterExtended', () => {
    const { ManuallyProvidedAtRoot1 } = craftService(
      { name: 'ManuallyProvidedAtRoot1', providedIn: 'manuallyProvidedAtRoot' },
      function* () {
        yield* state('manuallyProvidedAtRoot1', 0, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
          yield* craftMethod('decrement', () => update((v) => v - 1));
        });
      },
    );

    const { ManuallyProvidedAtRoot2 } = craftService(
      { name: 'ManuallyProvidedAtRoot2', providedIn: 'manuallyProvidedAtRoot' },
      function* () {
        yield* state('manuallyProvidedAtRoot2', 100, function* ({ update }) {
          yield* craftMethod('increment', () => update((v) => v + 1));
          yield* craftMethod('decrement', () => update((v) => v - 1));
        });
      },
    );

    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: { $provided: { initialValue: MaybeSignal<number> } }) {
        yield* state(
          'counter',
          toValue(inputs.$provided.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          },
        );
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'toProvide' },
      function* () {
        const manuallyProvidedAtRoot1 = (yield* ManuallyProvidedAtRoot1())
          .manuallyProvidedAtRoot1;
        const manuallyProvidedAtRoot2 = (yield* ManuallyProvidedAtRoot2())
          .manuallyProvidedAtRoot2;
        const partialCounter = (yield* Counter()).counter;

        yield* craftExpose('partialCounter', partialCounter);
        yield* craftExpose('manuallyProvidedAtRoot1', manuallyProvidedAtRoot1);
        yield* craftExpose('manuallyProvidedAtRoot2', manuallyProvidedAtRoot2);
      },
    );

    type CounterExtendedDependencies = GetServiceDependencies<
      typeof CounterExtended
    >;

    expectTypeOf<CounterExtendedDependencies>().toEqualTypeOf<{
      providedIn: 'toProvide';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        ManuallyProvidedAtRoot1: {
          providedIn: 'manuallyProvidedAtRoot';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
        };
        ManuallyProvidedAtRoot2: {
          providedIn: 'manuallyProvidedAtRoot';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
        };
        Counter: {
          providerNeedsArgument: true;
          providedIn: 'toProvide';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
        };
      };
    }>();
  });
});

describe('typing can track all derived dependencies (only the properties that are derived/used) for direct and child dependencies', () => {
  // todo simuler un composant/directive pour le inject?
  it('should enable to track Counter global scope', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'function' },
      function* (inputs: { initialValue: MaybeSignal<number> }) {
        yield* state(
          'counter',
          toValue(inputs.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          },
        );
      },
    );

    type CounterDependencies = GetServiceDependencies<typeof Counter>;

    expectTypeOf<CounterDependencies>().toEqualTypeOf<{
      providedIn: 'function';
      browserBoundary: false;
      appStart: false;
      dependencies: {};
    }>();
  });

  it('should enable to track derived properties from Counter dependency (without internal reactions)', () => {
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: { $provided: { initialValue: MaybeSignal<number> } }) {
        const counter = yield* state(
          'counter',
          toValue(inputs.$provided.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          },
        );
        yield* craftExpose('increment', counter.increment);
        yield* craftExpose('decrement', counter.decrement);
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'toProvide' },
      function* () {
        const partialCounter = yield* Counter({}, ({ counter, increment }) => ({
          counter,
          incrementCounter: increment,
        }));

        yield* craftExpose('partialCounter', partialCounter);
      },
    );

    type CounterDependencies = GetServiceDependencies<typeof CounterExtended>;

    expectTypeOf<CounterDependencies>().toEqualTypeOf<{
      providedIn: 'toProvide';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        Counter: {
          providerNeedsArgument: true;
          providedIn: 'toProvide';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
          derivedPropertiesUsed: {
            counter: GetServiceOutput<typeof Counter>['counter'];
            increment: GetServiceOutput<typeof Counter>['increment'];
          };
          derivedPropertiesExposed: {
            counter: GetServiceOutput<typeof Counter>['counter'];
            incrementCounter: GetServiceOutput<typeof Counter>['increment'];
          };
        };
      };
    }>();
  });

  it('should enable to track derived properties from Counter dependency (with internal reactions)', () => {
    const triggerDecrementObservable = new Subject<void>();
    const { Counter } = craftService(
      { name: 'Counter', providedIn: 'toProvide' },
      function* (inputs: { $provided: { initialValue: MaybeSignal<number> } }) {
        const counter = yield* state(
          'counter',
          toValue(inputs.$provided.initialValue),
          function* ({ update }) {
            yield* craftMethod('increment', () => update((v) => v + 1));
            yield* craftMethod('decrement', () => update((v) => v - 1));
          },
        );
        yield* craftExpose('increment', counter.increment);
        yield* craftExpose('decrement', counter.decrement);
      },
    );

    const { CounterExtended } = craftService(
      { name: 'CounterExtended', providedIn: 'toProvide' },
      function* () {
        const partialCounter = yield* Counter(
          {},
          function* ({ counter, increment, decrement }) {
            const stateRef = yield* counter();
            const triggerDecrementRef = yield* decrement();

            triggerDecrementObservable.subscribe(() => {
              craftUse(stateRef());
              triggerDecrementRef();
            });

            return {
              counter,
              incrementCounter: increment,
            };
          },
        );

        yield* craftExpose('partialCounter', partialCounter);
      },
    );

    type CounterDependencies = GetServiceDependencies<typeof CounterExtended>;

    expectTypeOf<CounterDependencies>().toEqualTypeOf<{
      providedIn: 'toProvide';
      browserBoundary: false;
      appStart: false;
      dependencies: {
        Counter: {
          providerNeedsArgument: true;
          providedIn: 'toProvide';
          browserBoundary: false;
          appStart: false;
          dependencies: {};
          derivedPropertiesUsed: {
            counter: GetServiceOutput<typeof Counter>['counter'];
            increment: GetServiceOutput<typeof Counter>['increment'];
            decrement: GetServiceOutput<typeof Counter>['decrement'];
          };
          derivedPropertiesExposed: {
            counter: GetServiceOutput<typeof Counter>['counter'];
            incrementCounter: GetServiceOutput<typeof Counter>['increment'];
          };
        };
      };
    }>();
  });
});

describe('craftService — providers', () => {
  it('providers are applied to the service factory generator', () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('service-factory');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    const { TrackedService } = craftService(
      { name: 'TrackedService', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', () => 1);
      },
    ).pipe(
      withProviders(() => [
        provideFnWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          trackingWrapper,
        ),
      ]),
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(TrackedService());
      expect(callLog).toEqual(['service-factory']);
    });
  });

  it('providers scoped to one craftService do not affect a sibling service', () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('called');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    const { SiblingA } = craftService(
      { name: 'SiblingA', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', () => 1);
      },
    ).pipe(
      withProviders(() => [
        provideFnWrapper(
          'Warning: dependency injection here is not type-safe and may fail at runtime',
          trackingWrapper,
        ),
      ]),
    );
    const { SiblingB } = craftService(
      { name: 'SiblingB', providedIn: 'global' },
      function* () {
        yield* craftExpose('value', () => 2);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      craftUse(SiblingB());
      expect(callLog).toEqual([]);

      craftUse(SiblingA());
      expect(callLog).toEqual(['called']);
    });
  });
});

describe.todo('contract à implémenter pour les services');

// todo later
describe.todo('compose/inject'); // todo tester si un composant override un provider si c'est bien résolu...

// todo later a "compose" helper that merge several services ?

// todo later
describe.todo(
  'testing exposing a public with symbol to know the deps and what to mock',
);

// todo later
describe.todo('enable inject options'); // handle optional params to expose....

// todo later queryparams, penser à des Symbol qui force à faire des merges, et pas à spread pour qu'on puisse les garder et les concaténer ?

// todo later injectService.explicit + oxlint pour connaître toutes les deps d'une injection déclarative ?
// readonly counter = Counter.explicit({initialValueRef: this.initialValue}, ({initialValueRef}) => ({ inputs:  {initialValue: initialValueRef}}})); // with a type that force to handle all the deps, and if a new dep is added in the craftService, it will throw an error until it's handled in the explicit call

// todo later with option like skipHost/optional
