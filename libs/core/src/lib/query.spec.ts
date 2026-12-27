import { computed, effect, signal, type Signal } from './host/craft-compat';
import { query, ResourceByIdLikeQueryRef } from './query';
import { expectTypeOf } from 'vitest';
import { CraftHttpClient, response } from './craft-http-client';
import type {
  IdentifierQueryInsertionContext,
  IdentifierQueryInsertionFactory,
} from './query.core';
import { craftMethod } from './craft-method';
import { craftService } from './craft-service';
import { craftPipe } from './craft-pipe';
import { ResourceByIdRef } from './resource-by-id';
import { CraftResourceRef } from './util/craft-resource-ref';
import { craftException, CraftExceptionResult } from './craft-exception';
import type { ExtractDeps } from './branded-component/branded-component';
import type { GetServiceDependencies } from './craft-service';
import {
  provideFnWrapObserver,
  provideFnWrapper,
  type FnWrapper,
} from './fn-wrapper';
import {
  injectQueryMethodRuntimeContext,
  type QueryMethodRuntimeContext,
} from './primitive-method-runtime-context';
import {
  providePrimitiveResourceRuntimeObserver,
  type PrimitiveResourceRuntimeContext,
} from './primitive-resource-runtime-context';
import { craftUse } from './craft-use';
import { craftGen } from './craft-gen';
import { catchTag, retry } from './craft-program-operators';
import { craftUntilSettled } from './craft-until-settled';
import { insertByIdentifierQuery, insertQueryPipe } from './insert-typed-pipes';
import {
  insertDeepYieldableValue,
  type YieldableReactiveProperties,
} from './reactive-read';
import { craftSignal } from './host/craft-signal';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { ɵregisterCraftTestProviders } from './craft-test-providers';
import {
  ɵprovideBehaviorProofRecording,
  ɵstartBehaviorProofRecording,
  ɵstopBehaviorProofRecording,
} from './behavior-proof-recorder';
import { craftExpose } from './craft-primitive-gen';
import { withProviders } from './with-providers';

const runInCraftContext = <T>(fn: () => T): T =>
  setupCraftServiceTest().injector.run(fn);

type User = {
  id: string;
  name: string;
  email: string;
};

describe('query', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });
  it('types the HTTP result of a generator loader without an insertion', () => {
    const request = () =>
      query('post', {
        params: () => 9001,
        loader: function* ({ params }) {
          return yield* CraftHttpClient.get(() => ({
            url: `/posts/${params}`,
            success: response<{ title: string }>(),
          }));
        },
      });
    const read = () => craftUse(craftUse(request()).value());
    expectTypeOf(read).returns.toEqualTypeOf<{ title: string } | undefined>();
  });

  it('1- should accept signal param as source', async () => {
    runInCraftContext(() => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => '5',
          loader: async ({ params }) => {
            return {
              id: params,
              name: 'John Doe',
              email: 'test@a.com',
            };
          },
        }),
      );
      expect(queryRef).toBeDefined();
      const queryResult = queryRef;
      expect(queryResult.resourceParamsSrc).toBeDefined();
      expect(craftUse(queryResult.resourceParamsSrc())).toEqual('5');
    });
  });

  it('preserves the previous value while a new query is loading by default', async () => {
    await runInCraftContext(async () => {
      const currentId = signal('first');
      const queryRef = craftUse(
        query('queryRef', {
          params: () => currentId(),
          loader: async ({ params }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { id: params };
          },
        }),
      );

      await vi.runAllTimersAsync();
      expect(craftUse(queryRef.value())).toEqual({ id: 'first' });

      currentId.set('second');
      expect(craftUse(queryRef.status())).toBe('reloading');
      expect(craftUse(queryRef.value())).toEqual({ id: 'first' });

      await vi.runAllTimersAsync();
      expect(craftUse(queryRef.value())).toEqual({ id: 'second' });
    });
  });

  it('can clear the previous query value while loading', async () => {
    await runInCraftContext(async () => {
      const currentId = signal('first');
      const queryRef = craftUse(
        query('queryRef', {
          params: () => currentId(),
          preservePreviousValue: () => false,
          loader: async ({ params }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { id: params };
          },
        }),
      );

      await vi.runAllTimersAsync();
      currentId.set('second');
      expect(craftUse(queryRef.status())).toBe('loading');
      expect(craftUse(queryRef.value())).toBeUndefined();
    });
  });

  it('should return undefined with value when status is error', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'error',
          loader: async ({ params }) => {
            throw new Error('Test error');
            return {
              id: params,
              name: 'John Doe',
              email: 'test@a.com',
            };
          },
        }),
      );

      await vi.runAllTimersAsync();
      // A thrown (technical) error surfaces as the craft `'exception'` status
      // without a business `craftException`.
      expect(craftUse(queryRef.status())).toBe('exception');
      expect(craftUse(queryRef.hasException())).toBe(false);
      expect(craftUse(queryRef.exception())).toBeUndefined();

      // value should return undefined without throwing
      expect(craftUse(queryRef.value())).toBeUndefined();
    });
  });

  it('settles a synchronous loader exception without Angular resource()', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'invalid',
          loader: ({ params }) =>
            craftException(
              { _tag: 'INVALID_QUERY', scope: 'loader' },
              { params },
            ),
        }),
      );

      await vi.runAllTimersAsync();

      expect(craftUse(queryRef.status())).toBe('exception');
      expect(craftUse(queryRef.hasException())).toBe(true);
      expect(craftUse(queryRef.exception())?._tag).toBe('INVALID_QUERY');
      expect(craftUse(queryRef.value())).toBeUndefined();
    });
  });

  it('invalidates an Angular computed settledValue after a successful load', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'ready',
          loader: async ({ params }) => ({ id: params }),
        }),
      );
      const rendered = computed(() => {
        try {
          return craftUse(queryRef.settledValue()).id;
        } catch {
          return 'pending';
        }
      });

      expect(rendered()).toBe('pending');
      await vi.runAllTimersAsync();

      expect(rendered()).toBe('ready');
    });
  });

  it('reloads automatically when Craft signal params change', async () => {
    await runInCraftContext(async () => {
      const currentId = craftSignal('first');
      const loaded: string[] = [];

      craftUse(
        query('queryRef', {
          params: () => currentId(),
          loader: async ({ params }) => {
            loaded.push(params);
            return { id: params };
          },
        }),
      );

      await vi.runAllTimersAsync();
      expect(loaded).toEqual(['first']);

      currentId.set('second');
      await vi.runAllTimersAsync();

      expect(loaded).toEqual(['first', 'second']);
    });
  });

  // Regression: a query whose `params`/`loader` are PLAIN (non-generator)
  // functions used to defer resolving its injector until those computeds first
  // ran — relying on the AMBIENT injection context at read time. A non-blocking
  // route guard awaits such a query via `craftUntilSettled(...)`, which subscribes
  // OUTSIDE an injection context, so the params source (`resourceParamsSrc`,
  // i.e. the wrapped params fn) first ran with no ambient context and failed
  // while resolving the injector. The injector is now captured eagerly at
  // construction.
  it('regression: non-generator query params source is callable from OUTSIDE an injection context', () => {
    let readParamsSrc: (() => unknown) | undefined;

    // Construct inside an injection context (the normal case).
    runInCraftContext(() => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'user-1',
          loader: async ({ params }) => ({ id: params }),
        }),
      );
      readParamsSrc = () => craftUse(queryRef.resourceParamsSrc());
    });

    // Read the params source from OUTSIDE any injection context — this is the
    // exact call (the wrapped params fn / `resourceParamsSrc`) that failed
    // while resolving the injector before the fix.
    expect(() => readParamsSrc?.()).not.toThrow();
    expect(readParamsSrc?.()).toBe('user-1');
  });

  it('typing: tracks generator dependencies from params, loader and insertions', async () => {
    const { UserIdService } = craftService(
      { name: 'UserIdService', providedIn: 'global' },
      function* () {
        yield* craftExpose('read', (): string => 'user-1');
      },
    );
    const { UserApiService } = craftService(
      { name: 'UserApiService', providedIn: 'global' },
      function* () {
        yield* craftExpose(
          'get',
          (userId: string): Promise<User> =>
            Promise.resolve({
              id: userId,
              name: 'John Doe',
              email: 'john@doe.com',
            }),
        );
      },
    );
    const { QueryTools } = craftService(
      { name: 'QueryTools', providedIn: 'global' },
      function* () {
        yield* craftExpose('prefix', (): string => 'user');
      },
    );

    runInCraftContext(() => {
      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: function* () {
              const userIdService = yield* UserIdService();
              return userIdService.read();
            },
            loader: function* ({ params }) {
              return yield* UserApiService.get(params);
            },
          },
          function* () {
            const queryTools = yield* QueryTools();

            yield* craftExpose('queryKey', `${queryTools.prefix()}:details`);
          },
        ),
      );

      type t = ExtractDeps<typeof queryRef>;
      expectTypeOf<ExtractDeps<typeof queryRef>>().toEqualTypeOf<{
        UserIdService: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
        };
        UserApiService: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
          derivedPropertiesUsed: {
            get: (userId: string) => Promise<User>;
          };
          derivedPropertiesExposed: {
            get: (userId: string) => Promise<User>;
          };
        };
        QueryTools: {
          providedIn: 'global';
          dependencies: {};
          browserBoundary: false;
          appStart: false;
        };
      }>();
    });
  });

  it('should resolve generator params, method, loader and insertions', async () => {
    const logs: string[] = [];
    const { UserIdRuntime } = craftService(
      { name: 'UserIdRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose('read', (): string => 'user-2');
      },
    );
    const { QueryLoggerRuntime } = craftService(
      { name: 'QueryLoggerRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose('log', (message: string) => {
          logs.push(message);
        });
      },
    );
    const { UserApiRuntime } = craftService(
      { name: 'UserApiRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose(
          'get',
          async (userId: string): Promise<User> => ({
            id: userId,
            name: 'Jane Doe',
            email: 'jane@doe.com',
          }),
        );
      },
    );

    await runInCraftContext(async () => {
      const autoQuery = craftUse(
        query(
          'autoQuery',
          {
            params: function* () {
              const userId = yield* UserIdRuntime();
              return userId.read();
            },
            loader: function* ({ params }) {
              const userApi = yield* UserApiRuntime();
              return userApi.get(params);
            },
          },
          function* () {
            const logger = yield* QueryLoggerRuntime();
            logger.log('auto:init');

            yield* craftExpose('initialized', true);
          },
        ),
      );

      const manualQuery = craftUse(
        query('manualQuery', {
          method: function* (userId: string) {
            const logger = yield* QueryLoggerRuntime();
            logger.log(`manual:${userId}`);
            return userId;
          },
          loader: function* ({ params }) {
            const userApi = yield* UserApiRuntime();
            return userApi.get(params);
          },
        }),
      );

      await vi.runAllTimersAsync();
      expect(autoQuery.initialized).toBe(true);
      expect(craftUse(autoQuery.value())?.id).toBe('user-2');

      manualQuery.call('user-3');
      await vi.runAllTimersAsync();

      expect(craftUse(manualQuery.value())?.id).toBe('user-3');
      expect(logs).toEqual(['auto:init', 'manual:user-3']);
    });
  });

  it('does not load a method query with the previous params during call', async () => {
    await runInCraftContext(async () => {
      const loaded: string[] = [];
      const queryRef = craftUse(
        query('manualQuery', {
          method: (term: string) => term,
          loader: async ({ params }) => {
            loaded.push(params);
            return { id: params };
          },
        }),
      );

      queryRef.call('user-3');
      await vi.runAllTimersAsync();

      expect(loaded).toEqual(['user-3']);
    });
  });

  it('does not retrigger a reactive method call while recording a proof', async () => {
    const unregister = ɵregisterCraftTestProviders([
      ɵprovideBehaviorProofRecording(),
    ]);
    try {
      await runInCraftContext(async () => {
        const loaded: string[] = [];
        const queryRef = craftUse(
          query('reactiveQuery', {
            method: (value: string) => value,
            loader: async ({ params }) => {
              loaded.push(params);
              return params;
            },
          }),
        );
        const trigger = signal(0);
        ɵstartBehaviorProofRecording();
        const effectRef = effect(() => {
          trigger();
          queryRef.call('same-value');
        });

        await vi.runAllTimersAsync();
        effectRef.destroy();
        const proof = ɵstopBehaviorProofRecording();

        expect(loaded).toEqual(['same-value']);
        expect(proof.steps).toHaveLength(1);
        expect(proof.steps[0]?.detail).toMatchObject({
          outcome: 'succeeded',
        });
      });
    } finally {
      ɵstopBehaviorProofRecording();
      unregister();
    }
  });
});

describe('query with identifier>', () => {
  // Without these the suite ran on the fake timers left by the one above.
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('adds identifier insertions only to selected resources in either pipe order', async () => {
    await runInCraftContext(async () => {
      const perIdentifier = insertByIdentifierQuery(function* ({
        id,
        params,
        resource,
      }: IdentifierQueryInsertionContext<
        string,
        { id: string },
        { id: string }
      >) {
        expectTypeOf(id).toEqualTypeOf<string>();
        expectTypeOf(params).toEqualTypeOf<
          Signal<{ id: string } | undefined>
        >();
        expectTypeOf(resource.cancelLoading).toBeFunction();
        yield* craftMethod('undo', () => resource.cancelLoading());
        yield* craftExpose('identifierLabel', id);
        yield* craftExpose(
          'derivedId',
          computed(() => id),
        );
      });
      const globalInsertion = function* () {
        yield* craftExpose('globalMarker', true);
      };
      type PerIdentifierOutputs =
        typeof perIdentifier extends IdentifierQueryInsertionFactory<
          string,
          { id: string },
          { id: string },
          infer Outputs
        >
          ? Outputs
          : never;
      expectTypeOf<keyof PerIdentifierOutputs>().toEqualTypeOf<
        'undo' | 'identifierLabel' | 'derivedId'
      >();
      expectTypeOf<
        PerIdentifierOutputs['identifierLabel']
      >().toEqualTypeOf<string>();
      const direct = craftUse(
        query(
          'identifierDirect',
          {
            params: () => ({ id: 'identifierDirect' }),
            identifier: (params) => params.id,
            loader: async ({ params }) => ({ id: params.id }),
          },
          perIdentifier,
        ),
      );
      expectTypeOf(direct.select('identifierDirect')!.undo).toBeFunction();
      expectTypeOf(direct.select('identifierDirect')!.derivedId).toBeFunction();
      const perIdentifierFirst = craftUse(
        query(
          'identifierFirst',
          {
            params: () => ({ id: 'identifierFirst' }),
            identifier: (params) => params.id,
            loader: async ({ params }) => ({ id: params.id }),
          },
          insertQueryPipe(perIdentifier, globalInsertion),
        ),
      );
      const globalFirst = craftUse(
        query(
          'globalFirst',
          {
            params: () => ({ id: 'globalFirst' }),
            identifier: (params) => params.id,
            loader: async ({ params }) => ({ id: params.id }),
          },
          insertQueryPipe(globalInsertion, perIdentifier),
        ),
      );
      await vi.runAllTimersAsync();

      expect('undo' in perIdentifierFirst).toBe(false);
      expect('globalMarker' in perIdentifierFirst).toBe(true);
      expectTypeOf(perIdentifierFirst).not.toHaveProperty('undo');
      expect(
        perIdentifierFirst.select('identifierFirst')?.identifierLabel,
      ).toBe('identifierFirst');
      expect(
        craftUse(perIdentifierFirst.select('identifierFirst')!.derivedId()),
      ).toBe('identifierFirst');
      expect(
        craftUse(perIdentifierFirst.select('identifierFirst')!.undo()),
      ).toBe(false);
      expect(globalFirst.select('globalFirst')?.identifierLabel).toBe(
        'globalFirst',
      );
      expect('globalMarker' in globalFirst).toBe(true);
      expect(craftUse(globalFirst.select('globalFirst')!.undo())).toBe(false);

      const created = perIdentifierFirst.selectOrCreate('created');
      expect(created.identifierLabel).toBe('created');
      perIdentifierFirst.resetResource('identifierFirst');
      expect(perIdentifierFirst.select('identifierFirst')).toBeUndefined();
      expect(
        perIdentifierFirst.selectOrCreate('identifierFirst').identifierLabel,
      ).toBe('identifierFirst');
    });
  });

  it('cancels only the selected identifier and restores its prior value', async () => {
    await runInCraftContext(async () => {
      const params = signal({ id: 'A' });
      const requests: Array<{
        id: string;
        version: number;
        signal: AbortSignal;
        resolve: (value: { id: string; version: number }) => void;
      }> = [];
      const versions = new Map<string, number>();
      const queryRef = craftUse(
        query(
          'cancelByIdentifier',
          {
            params: () => params(),
            identifier: (request) => request.id,
            loader: ({ params, abortSignal }) =>
              new Promise<{ id: string; version: number }>((resolve) => {
                const version = (versions.get(params.id) ?? 0) + 1;
                versions.set(params.id, version);
                requests.push({
                  id: params.id,
                  version,
                  signal: abortSignal,
                  resolve,
                });
              }),
          },
          insertByIdentifierQuery(function* ({
            id,
            params,
            resource,
          }: IdentifierQueryInsertionContext<
            string,
            { id: string; version: number },
            { id: string }
          >) {
            expectTypeOf(id).toEqualTypeOf<string>();
            expectTypeOf(params).toEqualTypeOf<
              Signal<{ id: string } | undefined>
            >();
            expectTypeOf(resource.value).toEqualTypeOf<
              Signal<{ id: string; version: number } | undefined>
            >();
            yield* craftMethod('undo', () => resource.cancelLoading());
          }),
        ),
      );

      const initialA = requests.find((request) => request.id === 'A')!;
      initialA.resolve({ id: 'A', version: initialA.version });
      await vi.runAllTimersAsync();
      expect(craftUse(queryRef.select('A')!.status())).toBe('resolved');

      craftUse(queryRef._resourceById())['A']!.reload();
      params.set({ id: 'B' });
      const reloadA = requests.find(
        (request) => request.id === 'A' && request.version === 2,
      )!;
      const firstB = requests.find((request) => request.id === 'B')!;
      const selectedA = queryRef.select('A')!;
      const selectedB = queryRef.select('B')!;

      expect(craftUse(selectedA.status())).toBe('reloading');
      expect(craftUse(selectedB.status())).toBe('loading');
      expect(craftUse(selectedA.undo())).toBe(true);
      expect(craftUse(selectedA.status())).toBe('resolved');
      expect(craftUse(selectedA.value())).toEqual({ id: 'A', version: 1 });
      expect(craftUse(selectedB.status())).toBe('loading');
      expect(reloadA.signal.aborted).toBe(true);
      expect(firstB.signal.aborted).toBe(false);

      reloadA.resolve({ id: 'A', version: 2 });
      firstB.resolve({ id: 'B', version: 1 });
      await vi.runAllTimersAsync();

      expect(craftUse(selectedA.status())).toBe('resolved');
      expect(craftUse(selectedA.value())).toEqual({ id: 'A', version: 1 });
      expect(craftUse(selectedB.value())).toEqual({ id: 'B', version: 1 });
    });
  });

  it('rejects identifier-only insertions on ungrouped queries', () => {
    runInCraftContext(() => {
      query(
        'ungroupedIdentifierInsertion',
        // @ts-expect-error this insertion requires an identifier query
        {
          params: () => 'item',
          loader: async ({ params }) => ({ id: params }),
        },
        insertByIdentifierQuery(function* () {
          yield* craftExpose('onlyOnSelection', true);
        }),
      );
      query(
        'ungroupedIdentifierPipe',
        // @ts-expect-error a mixed insertion pipe also requires identifier
        {
          params: () => 'item',
          loader: async ({ params }) => ({ id: params }),
        },
        insertQueryPipe(
          insertByIdentifierQuery(function* () {
            yield* craftExpose('onlyOnSelection', true);
          }),
          function* () {
            yield* craftExpose('global', true);
          },
        ),
      );
    });
  });

  it('runs an identifier insertion delegated with yield* (directly, in craftPipe, in a typed pipe)', async () => {
    await runInCraftContext(async () => {
      const perId = insertByIdentifierQuery(function* ({ id }) {
        yield* craftExpose('label', id);
      });
      const config = {
        params: () => 'a',
        identifier: (id: string) => id,
        loader: () => ({}),
      };
      const delegated = craftUse(
        query(
          'delegatedIdentifier',
          config,
          function* (ctx: Parameters<typeof perId>[0]) {
            yield* perId(ctx);
          },
        ),
      );
      const viaCraftPipe = craftUse(
        query(
          'craftPipeIdentifier',
          config,
          function* (ctx: Parameters<typeof perId>[0]) {
            yield* craftPipe(ctx, perId, function* () {
              yield* craftExpose('globalMarker', true);
            });
          },
        ),
      );
      const typedPipe = insertQueryPipe(perId, function* () {
        yield* craftExpose('globalMarker', true);
      });
      const viaNestedTypedPipe = craftUse(
        query(
          'nestedTypedPipeIdentifier',
          config,
          function* (ctx: Parameters<typeof perId>[0]) {
            yield* typedPipe(ctx as never);
          },
        ),
      );

      expectTypeOf(delegated.selectOrCreate('b').label).toEqualTypeOf<string>();
      expect(delegated.selectOrCreate('b').label).toBe('b');
      expect(delegated.select('a')?.label).toBe('a');
      expect('label' in delegated).toBe(false);

      expectTypeOf(
        viaCraftPipe.selectOrCreate('b').label,
      ).toEqualTypeOf<string>();
      expect(viaCraftPipe.selectOrCreate('b').label).toBe('b');
      expect(viaCraftPipe.globalMarker).toBe(true);
      expect('label' in viaCraftPipe).toBe(false);

      expect(viaNestedTypedPipe.selectOrCreate('b').label).toBe('b');
      expect(viaNestedTypedPipe.globalMarker).toBe(true);
    });
  });

  it('deepens the resolved value for a regular query', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query(
          'deepValueQuery',
          {
            params: () => 'user-1',
            loader: async () => ({
              id: 'user-1',
              profile: { displayName: 'Ada Lovelace' },
            }),
          },
          insertQueryPipe(insertDeepYieldableValue(), function* () {
            yield* craftExpose('marker', true);
          }),
        ),
      );

      await vi.runAllTimersAsync();

      expect(craftUse(queryRef.value.id())).toBe('user-1');
      expect(craftUse(queryRef.value.profile.displayName())).toBe(
        'Ada Lovelace',
      );
      expectTypeOf(queryRef.value.profile.displayName).toBeFunction();
    });
  });

  it('deepens the value returned by select for an identified query', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query(
          'deepIdentifiedValueQuery',
          {
            params: () => 'user-1',
            identifier: (id: string) => id,
            loader: async ({ params }) => ({
              id: params,
              profile: { displayName: 'Ada Lovelace' },
            }),
          },
          insertDeepYieldableValue(),
        ),
      );

      await vi.runAllTimersAsync();

      const selected = queryRef.select('user-1');
      expect(selected).toBeDefined();
      expect(craftUse(selected!.value.profile.displayName())).toBe(
        'Ada Lovelace',
      );
      expectTypeOf(selected!.value.profile.displayName).toBeFunction();

      const created = queryRef.selectOrCreate('user-2');
      expect(craftUse(created.value.profile.displayName())).toBeUndefined();
    });
  });

  it('selectOrCreate returns an idle resource without changing select', async () => {
    runInCraftContext(() => {
      const queryRef = craftUse(
        query('queryRef', {
          method: (id: string) => id,
          identifier: (id: string) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      expect(queryRef.select('missing')).toBeUndefined();

      const selected = queryRef.selectOrCreate('missing');
      expect(selected).toBeDefined();
      expect(craftUse(selected.status())).toBe('idle');
      expect(queryRef.select('missing')).toBeDefined();
    });
  });

  it('Retrieve returned types of queryByIdFn', async () => {
    runInCraftContext(() => {
      const queryByIdFn = craftUse(
        query('queryByIdFn', {
          params: () => '5',
          identifier: (params: string) => params,
          loader: async ({ params }) => {
            return {
              id: params,
              name: 'John Doe',
              email: 'test@a.com',
            };
          },
        }),
      );

      expectTypeOf(queryByIdFn).toMatchTypeOf<
        YieldableReactiveProperties<
          ResourceByIdLikeQueryRef<
            {
              id: string;
              name: string;
              email: string;
            },
            string,
            false,
            unknown,
            string,
            {},
            string,
            {
              params: never;
              loader: never;
            }
          >
        >
      >();
    });
  });
});

describe('craftService using query', () => {
  it('1- Should expose a query resource', async () => {
    const { QueryStore } = craftService(
      { name: 'QueryStore', providedIn: 'global' },
      function* () {
        yield* query('user', {
          params: () => '5',
          loader: async ({ params }) => {
            return {
              id: params,
              name: 'John Doe',
              email: 'test@a.com',
            };
          },
        });
      },
    );

    runInCraftContext(() => {
      const store = craftUse(QueryStore());

      expect(store.user).toBeDefined();
    });
  });
});

describe('query Insertions output', () => {
  it('should accept an Insertions output, that appear in the store', async () => {
    const { QueryStore } = craftService(
      { name: 'QueryStore', providedIn: 'global' },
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
              };
            },
          },
          function* () {
            yield* craftExpose('pagination', {
              page: 1,
            });
          },
        );
      },
    );
    runInCraftContext(() => {
      const store = craftUse(QueryStore());
      expect(store.user.pagination).toEqual({ page: 1 });
      expect(store.user.pagination).toBeDefined();
    });
  });

  it('should accept an Insertion, with the correct resource infer', async () => {
    const { QueryStore } = craftService(
      { name: 'QueryStore', providedIn: 'global' },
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
              };
            },
          },
          function* (data) {
            // `toMatchTypeOf`, like the resourceById sibling below: the
            // context replaces `settledValue` with its yieldable counterpart,
            // so the ref is a structural superset rather than an equal.
            expectTypeOf(data.resource).toMatchTypeOf<
              YieldableReactiveProperties<
                Omit<
                  CraftResourceRef<
                    NoInfer<{
                      id: string;
                      name: string;
                      email: string;
                    }>,
                    string,
                    'user'
                  >,
                  'settledValue'
                >
              >
            >();
            expect(data.resource).toBeDefined();
            yield* craftExpose('pagination', {
              page: 1,
            });
          },
        );
      },
    );
    runInCraftContext(() => {
      const store = craftUse(QueryStore());
      expect(store.user.pagination).toEqual({ page: 1 });
      expect(store.user.pagination).toBeDefined();
    });
  });

  it('should accept an Insertion, with the correct resourceById infer', async () => {
    const { QueryStore } = craftService(
      { name: 'QueryStore', providedIn: 'global' },
      function* () {
        yield* query(
          'user',
          {
            params: () => '5',
            identifier: (params) => params,
            loader: async ({ params }) => {
              return {
                id: params,
                name: 'John Doe',
                email: 'test@a.com',
              };
            },
          },
          function* (data) {
            expectTypeOf(data.resourceById).toMatchTypeOf<
              YieldableReactiveProperties<
                ResourceByIdRef<
                  string,
                  NoInfer<{
                    id: string;
                    name: string;
                    email: string;
                  }>,
                  string
                >
              >
            >();
            expect(data.resourceById).toBeDefined();
            yield* craftExpose('pagination', {
              page: 1,
            });
          },
        );
      },
    );
    runInCraftContext(() => {
      const store = craftUse(QueryStore());
      expect(store.user.pagination).toEqual({ page: 1 });
      expect(store.user.pagination).toBeDefined();
    });
  });

  it('should accept an insertion output, that appear in the store', async () => {
    const { QueryStore } = craftService(
      { name: 'QueryStore', providedIn: 'global' },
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
          function* (data) {
            console.log('data', data);
            yield* craftExpose('pagination', {
              page: 1,
            });
          },
        );
      },
    );
    runInCraftContext(() => {
      const store = craftUse(QueryStore());
      expectTypeOf(store.user.pagination).toEqualTypeOf<{
        page: number;
      }>();
      expect(store.user.pagination).toBeDefined();
    });
  });
  it('should accept multiple insertions, that appear in the store', async () => {
    const { QueryStore } = craftService(
      { name: 'QueryStore', providedIn: 'global' },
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
                yield* craftExpose('someOtherInfo', true);
              },
            );
          },
        );
      },
    );
    runInCraftContext(() => {
      const store = craftUse(QueryStore());
      //insert 1
      expectTypeOf(store.user.pagination).toEqualTypeOf<{
        page: number;
      }>();
      expect(store.user.pagination).toBeDefined();

      //insert 2
      expectTypeOf(store.user.someOtherInfo).toEqualTypeOf<boolean>();
      expect(store.user.someOtherInfo).toBeDefined();
    });
  });
  it('should accept seven insertions, all outputs appear in the store', async () => {
    const { QueryStore } = craftService(
      { name: 'QueryStore', providedIn: 'global' },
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
                yield* craftExpose('ext1', 1);
              },
              // insert 2
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext2', inserts.ext1 + 1);
              },
              // insert 3
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext3', inserts.ext2 + 1);
              },
              // insert 4
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext4', inserts.ext3 + 1);
              },
              // insert 5
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext5', inserts.ext4 + 1);
              },
              // insert 6
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext6', inserts.ext5 + 1);
              },
              // insert 7
              function* ({ insertions: inserts }) {
                yield* craftExpose('ext7', inserts.ext6 + 1);
              },
            );
          },
        );
      },
    );
    runInCraftContext(() => {
      const store = craftUse(QueryStore());
      expectTypeOf(store.user.ext1).toEqualTypeOf<number>();
      expectTypeOf(store.user.ext2).toEqualTypeOf<number>();
      expectTypeOf(store.user.ext3).toEqualTypeOf<number>();
      expectTypeOf(store.user.ext4).toEqualTypeOf<number>();
      expectTypeOf(store.user.ext5).toEqualTypeOf<number>();
      expectTypeOf(store.user.ext6).toEqualTypeOf<number>();
      expectTypeOf(store.user.ext7).toEqualTypeOf<number>();
      expect(store.user.ext1).toBeDefined();
      expect(store.user.ext2).toBeDefined();
      expect(store.user.ext3).toBeDefined();
      expect(store.user.ext4).toBeDefined();
      expect(store.user.ext5).toBeDefined();
      expect(store.user.ext6).toBeDefined();
      expect(store.user.ext7).toBeDefined();
    });
  });
});

describe('query exceptions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('typing: exposes exceptions in insertions context', async () => {
    runInCraftContext(() => {
      const shouldFail = signal(true);

      craftUse(
        query(
          'user',
          {
            params: () =>
              shouldFail()
                ? craftException(
                    { _tag: 'INVALID_USER_ID' },
                    { reason: 'missing' as const },
                  )
                : 'user-1',
            loader: async ({ params }) => {
              return shouldFail()
                ? craftException(
                    { _tag: 'INVALID_USER_ID' },
                    { reason: 'missing' as const },
                  )
                : {
                    id: params,
                    name: 'John Doe',
                    email: 'test@a.com',
                  };
            },
          },
          function* ({ exceptions, hasException, state, resourceParamsSrc }) {
            const _state = yield* state();
            expectTypeOf(_state).toEqualTypeOf<{
              id: string;
              name: string;
              email: string;
            }>();
            const _resourceParamsSrc = craftUse(resourceParamsSrc());
            expectTypeOf(_resourceParamsSrc).toEqualTypeOf<
              string | undefined
            >();
            const _hasException = yield* hasException();
            expectTypeOf(_hasException).toEqualTypeOf<boolean>();
            const _exceptions4 = yield* exceptions();
            expectTypeOf(_exceptions4).toEqualTypeOf<{
              list: (
                | CraftExceptionResult<
                    {
                      _tag: 'INVALID_USER_ID';
                      scope: 'params';
                    },
                    {
                      reason: 'missing';
                    }
                  >
                | CraftExceptionResult<
                    {
                      _tag: 'INVALID_USER_ID';
                      scope: 'loader';
                    },
                    {
                      reason: 'missing';
                    }
                  >
              )[];
              params?:
                | CraftExceptionResult<
                    {
                      _tag: 'INVALID_USER_ID';
                      scope: 'params';
                    },
                    {
                      reason: 'missing';
                    }
                  >
                | undefined;
              loader?:
                | CraftExceptionResult<
                    {
                      _tag: 'INVALID_USER_ID';
                      scope: 'loader';
                    },
                    {
                      reason: 'missing';
                    }
                  >
                | undefined;
            }>();
            expectTypeOf(exceptions).toBeFunction();
            const _exceptions3 = yield* exceptions();
            expectTypeOf(_exceptions3).toHaveProperty('list').toBeArray();
            const _exceptions2 = yield* exceptions();
            expectTypeOf(_exceptions2).toHaveProperty('params');
            const _exceptions = yield* exceptions();
            expectTypeOf(_exceptions).toHaveProperty('loader');
          },
        ),
      );
    });
  });

  it('typing: captures exception returned by params and loader ', async () => {
    await runInCraftContext(async () => {
      const shouldFail = signal(true);
      const queryRef = craftUse(
        query('queryRef', {
          params: () =>
            shouldFail()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : 'user-1',
          loader: async ({ params }) => {
            return shouldFail()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : {
                  id: params,
                  name: 'John Doe',
                  email: 'test@a.com',
                };
          },
        }),
      );

      await vi.runAllTimersAsync();
      expectTypeOf(craftUse(queryRef.exceptions()).list).toEqualTypeOf<
        (
          | CraftExceptionResult<
              {
                _tag: 'INVALID_USER_ID';
                scope: 'params';
              },
              {
                reason: 'missing';
              }
            >
          | CraftExceptionResult<
              {
                _tag: 'INVALID_USER_ID';
                scope: 'loader';
              },
              {
                reason: 'missing';
              }
            >
        )[]
      >();
    });
  });
  it('typing with identifier: captures exception returned by params and loader ', async () => {
    await runInCraftContext(async () => {
      const shouldFail = signal(true);
      const queryRef = craftUse(
        query('queryRef', {
          params: () =>
            shouldFail()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : 'user-1',
          identifier: (id: 'user-1') => id,
          loader: async ({ params }) => {
            return shouldFail()
              ? craftException(
                  {
                    _tag: 'API_ERROR',
                  },
                  { reason: 'missing user' as const },
                )
              : {
                  id: params,
                  name: 'John Doe',
                  email: 'test@a.com',
                };
          },
        }),
      );

      await vi.runAllTimersAsync();
      expectTypeOf(craftUse(queryRef.exceptions()).list).toEqualTypeOf<
        (
          | CraftExceptionResult<
              {
                _tag: 'INVALID_USER_ID';
                scope: 'params';
              },
              {
                reason: 'missing';
              }
            >
          | CraftExceptionResult<
              {
                _tag: 'API_ERROR';
                scope: 'loader';
                identifier: 'user-1';
              },
              {
                reason: 'missing user';
              }
            >
        )[]
      >();
      expectTypeOf(craftUse(queryRef.exceptions()).params).toEqualTypeOf<
        | CraftExceptionResult<
            {
              _tag: 'INVALID_USER_ID';
              scope: 'params';
            },
            {
              reason: 'missing';
            }
          >
        | undefined
      >();
      expectTypeOf(craftUse(queryRef.exceptions()).loader).toEqualTypeOf<
        Partial<
          Record<
            'user-1',
            CraftExceptionResult<
              {
                _tag: 'API_ERROR';
                scope: 'loader';
                identifier: 'user-1';
              },
              {
                reason: 'missing user';
              }
            >
          >
        >
      >();
    });
  });
  it('typing with identifier: return a select exceptions for an identifier ', async () => {
    await runInCraftContext(async () => {
      const shouldFail = signal(true);
      const queryRef = craftUse(
        query('queryRef', {
          params: () =>
            shouldFail()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : ('user-1' as string),
          identifier: (id: string) => id,
          loader: async ({ params }) => {
            return shouldFail()
              ? shouldFail()
                ? craftException(
                    {
                      _tag: 'API_ERROR',
                      scope: 'loader',
                    },
                    { reason: 'missing1' as const },
                  )
                : craftException(
                    {
                      _tag: 'API_ERROR',
                      scope: 'loader',
                    },
                    { reason: 'missing2' as const },
                  )
              : {
                  id: params,
                  name: 'John Doe',
                  email: 'test@a.com',
                };
          },
        }),
      );

      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(queryRef.exceptions()).loader).toEqualTypeOf<
        Partial<
          Record<
            string,
            | CraftExceptionResult<
                {
                  _tag: 'API_ERROR';
                  scope: 'loader';
                  identifier: string;
                },
                {
                  reason: 'missing1';
                }
              >
            | CraftExceptionResult<
                {
                  _tag: 'API_ERROR';
                  scope: 'loader';
                  identifier: string;
                },
                {
                  reason: 'missing2';
                }
              >
          >
        >
      >();

      expectTypeOf(
        queryRef.select('')
          ? craftUse(queryRef.select('')!.exceptions()).loader
          : undefined,
      ).toEqualTypeOf<
        | CraftExceptionResult<
            {
              _tag: 'API_ERROR';
              scope: 'loader';
              identifier: string;
            },
            {
              reason: 'missing1';
            }
          >
        | CraftExceptionResult<
            {
              _tag: 'API_ERROR';
              scope: 'loader';
              identifier: string;
            },
            {
              reason: 'missing2';
            }
          >
        | undefined
      >();
    });
  });

  it('captures exception returned by params and prevents loader execution', async () => {
    await runInCraftContext(async () => {
      const shouldFail = signal(true);
      const loader = vi.fn(async ({ params }: { params: string }) => ({
        id: params,
      }));

      const queryRef = craftUse(
        query('queryRef', {
          params: () =>
            shouldFail()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : 'user-1',
          loader: loader as any,
        }),
      );

      await vi.runAllTimersAsync();
      expect(loader).not.toHaveBeenCalled();
      expect(craftUse(queryRef.resourceParamsSrc())).toBeUndefined();
      expect(craftUse(queryRef.hasException())).toBe(true);
      expect(craftUse(queryRef.status())).toBe('exception');
      expect(craftUse(queryRef.exception())).toBe(
        craftUse(queryRef.exceptions()).list[0],
      );
      expect(craftUse(queryRef.exceptions()).params?.payload.reason).toEqual(
        'missing',
      );

      shouldFail.set(false);
      await vi.runAllTimersAsync();

      expect(craftUse(queryRef.exceptions()).params).toBeUndefined();
      expect(craftUse(queryRef.hasException())).toBe(false);
      expect(craftUse(queryRef.exception())).toBeUndefined();

      expect(craftUse(queryRef.status())).toBe('resolved');
    });
  });

  it('captures exception returned by loader without exposing a value', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'user-1',
          loader: async () =>
            craftException(
              { _tag: 'INVALID_USER_ID', scope: 'loader' },
              { from: 'loader' as const },
            ),
        }),
      );

      await vi.runAllTimersAsync();

      expect(craftUse(queryRef.exceptions()).loader?.INVALID_USER_ID).toEqual({
        from: 'loader',
      });
      expect(craftUse(queryRef.value())).toBeUndefined();
      expect(craftUse(queryRef.hasException())).toBe(true);
      // Returning a `craftException` from the loader flips the craft status to
      // `'exception'` and exposes the primary exception via `exception()`.
      expect(craftUse(queryRef.status())).toBe('exception');
      expect(craftUse(queryRef.exception())).toBe(
        craftUse(queryRef.exceptions()).list[0],
      );
      expect(craftUse(queryRef.exception())?._tag).toBe('INVALID_USER_ID');
    });
  });

  it('captures exception returned by method and does not trigger loader', async () => {
    await runInCraftContext(async () => {
      const loader = vi.fn(async ({ params }: { params: string }) => ({
        id: params,
      }));
      const queryRef = craftUse(
        query('queryRef', {
          method: (value: string) =>
            value.length < 3
              ? craftException(
                  { _tag: 'SEARCH_TERM_TOO_SHORT' },
                  { min: 3, received: value.length },
                )
              : value,
          loader: loader as any,
        }),
      );

      queryRef.call('ab');
      await vi.runAllTimersAsync();

      expect(loader).not.toHaveBeenCalled();
      expect(craftUse(queryRef.resourceParamsSrc())).toBeUndefined();
      expect(craftUse(queryRef.exceptions()).list[0]?.payload).toEqual({
        min: 3,
        received: 2,
      });
    });
  });

  it.todo('captures and auto-clears computedInsertion exceptions', () => {
    runInCraftContext(() => {
      const shouldFail = signal(true);
      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: () => 'x',
            loader: async () => ({ id: 'x' }),
          },
          function* () {
            yield* craftExpose(
              'computedFailure',
              computed(() =>
                shouldFail()
                  ? craftException(
                      { _tag: 'COMPUTED_FAILURE' },
                      { from: 'computed' as const },
                    )
                  : undefined,
              ),
            );
          },
        ),
      );

      expect(craftUse(queryRef.computedFailure())).toBeUndefined();
      // expect(queryRef.exceptions().computedInsertion.COMPUTED_FAILURE).toEqual({
      //   from: 'computed',
      // });

      // shouldFail.set(false);
      // expect(queryRef.computedFailure()).toBeUndefined();
      // expect(queryRef.exceptions().computedInsertion).toEqual({});
      // expect(queryRef.hasException()).toBe(false);
    });
  });

  it.todo('captures and auto-clears methodInsertion exceptions', () => {
    runInCraftContext(() => {
      const shouldFail = signal(true);
      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: () => 'x',
            loader: async () => ({ id: 'x' }),
          },
          function* () {
            yield* craftMethod('validateName', () =>
              shouldFail()
                ? craftException(
                    { _tag: 'PARAM_VALUE_MISMATCH' },
                    { expected: 'x', actual: 'y' },
                  )
                : undefined,
            );
          },
        ),
      );

      queryRef.validateName();
      // expect(
      //   queryRef.exceptions().methodInsertion.PARAM_VALUE_MISMATCH,
      // ).toEqual({
      //   expected: 'x',
      //   actual: 'y',
      // });

      // shouldFail.set(false);
      // queryRef.validateName();
      // expect(queryRef.exceptions().methodInsertion).toEqual({});
    });
  });

  it('maps loader exceptions by identifier only when identifier is provided on the exception', async () => {
    await runInCraftContext(async () => {
      const current = signal<'A' | 'B'>('A');
      const queryRef = craftUse(
        query('queryRef', {
          params: () => current(),
          identifier: (id: 'A' | 'B') => id,
          loader: async ({ params }) =>
            craftException({ _tag: 'PARSE_FAILED' }, { params }),
        }),
      );

      await vi.runAllTimersAsync();
      expect(craftUse(queryRef.exceptions()).loader['A']?.payload).toEqual({
        params: 'A',
      });
      expect(craftUse(queryRef.exceptions()).loader['A']?.identifier).toBe('A');

      current.set('B');
      await vi.runAllTimersAsync();

      // The 'A' exception stays mapped under its identifier while 'B' fails too.
      expect(craftUse(queryRef.exceptions()).loader['A']).toBeDefined();
      expect(
        craftUse(queryRef.exceptions()).list.some(
          (item) => item.identifier === 'A',
        ),
      ).toBe(true);
      expect(
        craftUse(queryRef.exceptions()).list.some(
          (item) => item.identifier === 'B',
        ),
      ).toBe(true);
    });
  });

  it('keeps params exceptions global in parallel query', async () => {
    await runInCraftContext(async () => {
      const current = signal<'A' | 'B'>('A');
      const queryRef = craftUse(
        query('queryRef', {
          params: () =>
            current()
              ? craftException({ _tag: 'INVALID_ID' }, { params: current() })
              : current(),
          identifier: (id: 'A' | 'B') => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      await vi.runAllTimersAsync();

      expect(craftUse(queryRef.exceptions()).params?.payload).toEqual({
        params: 'A',
      });
      expect(craftUse(queryRef.exceptions()).loader).toEqual({});
      expect(craftUse(queryRef.hasException())).toBe(true);
    });
  });

  it('exposes typed exception accessors from params and insertions', async () => {
    runInCraftContext(() => {
      const current = signal<'A' | 'B'>('A');
      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: () =>
              current()
                ? craftException(
                    { _tag: 'PARAM_VALUE_MISMATCH' },
                    { from: 'params' as const },
                  )
                : current(),
            loader: async ({ params }) => ({ id: params }),
          },
          function* () {
            yield* craftExpose(
              'computedFailure',
              computed(() =>
                craftException(
                  { _tag: 'COMPUTED_VALUE_MISMATCH' },
                  { from: 'insertion-1' as const },
                ),
              ),
            );
            yield* craftMethod('validate', () =>
              craftException(
                { _tag: 'METHOD_VALUE_MISMATCH' },
                { value: 'x' as string },
              ),
            );
          },
        ),
      );

      expectTypeOf(
        craftUse(queryRef.exceptions()).params?.PARAM_VALUE_MISMATCH,
      ).toEqualTypeOf<{ from: 'params' } | undefined>();
    });
  });
});

describe('query — providers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exposes the query runtime context to insertion method wrappers', async () => {
    let runtimeContext: QueryMethodRuntimeContext | undefined;
    let observedRuntimeContext: QueryMethodRuntimeContext | undefined;
    const runtimeContextWrapper = provideFnWrapper(
      'Warning: dependency injection here is not type-safe and may fail at runtime',
      function* (factory, thisArg, args) {
        runtimeContext = injectQueryMethodRuntimeContext() ?? runtimeContext;
        return yield* factory.apply(thisArg, args);
      },
    );

    runInCraftContext(() => {
      const queryRef = craftUse(
        query(
          'queryRef',
          {
            params: () => 'initial',
            loader: async () => ({ count: 0 }),
          },
          function* ({ set }) {
            yield* craftMethod('initialize', () => set({ count: 1 }));
          },
        ).pipe(
          withProviders(() => [
            runtimeContextWrapper,
            provideFnWrapObserver(() => {
              observedRuntimeContext =
                injectQueryMethodRuntimeContext() ?? observedRuntimeContext;
            }),
          ]),
        ),
      );

      expect(observedRuntimeContext?.kind).toBe('query');
      queryRef.initialize();

      expect(runtimeContext?.kind).toBe('query');
      expect(runtimeContext?.get()).toEqual({ count: 1 });
      expect(runtimeContext?.originalSource).toContain('count: 1');
      runtimeContext?.patch(() => ({ count: 10 }));
      expect(runtimeContext?.get()).toEqual({ count: 10 });
    });
  });

  it('exposes the root query resource context to runtime observers', async () => {
    let resourceContext: PrimitiveResourceRuntimeContext | undefined;

    runInCraftContext(() => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'initial',
          loader: async () => ({ count: 0 }),
        }).pipe(
          withProviders(() => [
            providePrimitiveResourceRuntimeObserver((context) => {
              resourceContext = context;
            }),
          ]),
        ),
      );

      expect(resourceContext?.kind).toBe('query');
      expect(resourceContext?.grouped).toBe(false);
      resourceContext?.set({ count: 1 });
      expect(resourceContext?.get()).toEqual({ count: 1 });
      resourceContext?.patch(() => ({ count: 2 }));
      expect(craftUse(queryRef.value())).toEqual({ count: 2 });
    });
  });

  it('exposes selected query resource instances to runtime observers', async () => {
    let resourceContext: PrimitiveResourceRuntimeContext | undefined;

    runInCraftContext(() => {
      const queryRef = craftUse(
        query('queryRef', {
          method: (id: string) => ({ id }),
          identifier: (params: { id: string }) => params.id,
          loader: async ({ params }) => ({ id: params.id, name: 'server' }),
        }).pipe(
          withProviders(() => [
            providePrimitiveResourceRuntimeObserver((context) => {
              resourceContext = context;
            }),
          ]),
        ),
      );

      expect(resourceContext?.kind).toBe('query');
      expect(resourceContext?.grouped).toBe(true);
      resourceContext?.set({ id: 'page-1', name: 'local' }, 'page-1');
      expect(resourceContext?.ids()).toEqual(['page-1']);
      expect(resourceContext?.get('page-1')).toEqual({
        id: 'page-1',
        name: 'local',
      });

      resourceContext?.update(
        (current) => ({ ...(current as object), name: 'updated' }),
        'page-1',
      );
      expect(craftUse(queryRef.select('page-1')?.value())).toEqual({
        id: 'page-1',
        name: 'updated',
      });
    });
  });

  it('requires update rather than patch for an array query value', async () => {
    let resourceContext: PrimitiveResourceRuntimeContext | undefined;

    runInCraftContext(() => {
      craftUse(
        query('user', {
          params: () => 'initial',
          loader: async () => [],
        }).pipe(
          withProviders(() => [
            providePrimitiveResourceRuntimeObserver((context) => {
              resourceContext = context;
            }),
          ]),
        ),
      );

      resourceContext?.set([{ id: '1', name: 'Romain' }]);
      expect(() => resourceContext?.patch(() => ({}))).toThrow(
        'use update to replace arrays or primitives',
      );
      resourceContext?.update((current) =>
        (current as User[]).map((user) => ({ ...user, name: 'Simon' })),
      );
      expect(resourceContext?.get()).toEqual([{ id: '1', name: 'Simon' }]);
    });
  });

  it('providers are applied to query loader generator', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('loader');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    await runInCraftContext(async () => {
      runInCraftContext(() =>
        craftUse(
          query('user', {
            params: () => 'user-1',
            loader: async ({ params }) => ({ id: params }),
          }).pipe(
            withProviders(() => [
              provideFnWrapper(
                'Warning: dependency injection here is not type-safe and may fail at runtime',
                trackingWrapper,
              ),
            ]),
          ),
        ),
      );

      await vi.runAllTimersAsync();
      expect(callLog).toContain('loader');
    });
  });

  it('providers scoped to one query do not affect a sibling query', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('called');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    await runInCraftContext(async () => {
      // Create withoutProvider first — its load should NOT call trackingWrapper
      craftUse(
        query('user', {
          params: () => 'user-1',
          loader: async ({ params }) => ({ id: params }),
        }),
      );
      await vi.runAllTimersAsync();
      expect(callLog).toEqual([]);

      // Now create withProvider — its load SHOULD call trackingWrapper
      runInCraftContext(() =>
        craftUse(
          query('user', {
            params: () => 'user-1',
            loader: async ({ params }) => ({ id: params }),
          }).pipe(
            withProviders(() => [
              provideFnWrapper(
                'Warning: dependency injection here is not type-safe and may fail at runtime',
                trackingWrapper,
              ),
            ]),
          ),
        ),
      );
      await vi.runAllTimersAsync();
      expect(callLog.length).toBeGreaterThan(0);
    });
  });

  it('typing: query accepts BrandedServiceProvider in providers without type errors', async () => {
    const { QueryService, provideQueryService } = craftService(
      { name: 'QueryService', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('getValue', () => 42);
      },
    );

    runInCraftContext(() => {
      const withoutProviders = craftUse(
        query('withoutProviders', {
          params: () => 'user-1',
          loader: function* ({ params }) {
            yield* QueryService();
            return Promise.resolve({ id: params });
          },
        }),
      );
      type WithoutDeps = ExtractDeps<typeof withoutProviders>;
      expectTypeOf<
        'QueryService' extends keyof WithoutDeps ? true : false
      >().toEqualTypeOf<true>();

      const scopedQuery = craftUse(
        query('withProviders', {
          params: () => 'user-1',
          loader: async ({ params }) => ({ id: params }),
        }).pipe(withProviders(() => [provideQueryService()])),
      );
      expectTypeOf(scopedQuery.hasValue).toBeFunction();
    });
  });
});

describe('query — withProviders dependency proof', () => {
  it('removes from the host the services the piped providers satisfy', () => {
    const { Api, provideApi } = craftService(
      { name: 'Api', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('get', () => 42);
      },
    );
    const { Other } = craftService(
      { name: 'Other', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('get', () => 1);
      },
    );
    const { Piped } = craftService(
      { name: 'Piped', providedIn: 'global' },
      function* () {
        yield* query('piped', {
          params: () => true,
          loader: function* () {
            yield* Api();
            yield* Other();
            return 1;
          },
        }).pipe(withProviders(() => [provideApi()]));
      },
    );
    const { Bare } = craftService(
      { name: 'Bare', providedIn: 'global' },
      function* () {
        yield* query('bare', {
          params: () => true,
          loader: function* () {
            yield* Api();
            return 1;
          },
        });
      },
    );
    expectTypeOf<
      keyof GetServiceDependencies<typeof Piped>['dependencies']
    >().toEqualTypeOf<'Other'>();
    expectTypeOf<
      keyof GetServiceDependencies<typeof Bare>['dependencies']
    >().toEqualTypeOf<'Api'>();
  });
});

describe('query — loader programs (async pump)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.useRealTimers();
  });

  const userNotFound = craftGen(function* (userId: string) {
    return craftException({ _tag: 'USER_NOT_FOUND' }, { userId });
  });

  it('resolves a generator loader suspended on an craftUntilSettled promise await', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'user-1',
          loader: function* ({ params }) {
            const user = yield* craftUntilSettled(
              (function* () {
                return Promise.resolve({
                  id: params,
                  name: 'Jane Doe',
                  email: 'jane@doe.com',
                });
              })(),
            );
            return user;
          },
        }),
      );

      await vi.runAllTimersAsync();

      expect(craftUse(queryRef.status())).toBe('resolved');
      expect(craftUse(queryRef.value())?.id).toBe('user-1');
    });
  });

  it('surfaces an uncaught program short-circuit as the loader exception', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'user-1',
          loader: function* ({ params }) {
            yield* userNotFound(params);
            return { id: params, name: 'never', email: 'never@x.com' };
          },
        }),
      );

      await vi.runAllTimersAsync();

      // No technical rethrow: the short-circuit feeds the exception channel.
      expect(craftUse(queryRef.status())).toBe('exception');
      expect(craftUse(queryRef.hasException())).toBe(true);
      expect(craftUse(queryRef.exception())?._tag).toBe('USER_NOT_FOUND');
      expect(craftUse(queryRef.exception())?.payload).toEqual({
        userId: 'user-1',
      });
      expect(craftUse(queryRef.value())).toBeUndefined();
    });
  });

  it('recovers through .pipe(catchTag(...)) inside a generator loader', async () => {
    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'user-1',
          loader: function* ({ params }) {
            return yield* userNotFound(params).pipe(
              catchTag('USER_NOT_FOUND', function* () {
                return { id: 'guest', name: 'Guest', email: 'guest@x.com' };
              }),
            );
          },
        }),
      );

      await vi.runAllTimersAsync();

      expect(craftUse(queryRef.status())).toBe('resolved');
      expect(craftUse(queryRef.hasException())).toBe(false);
      expect(craftUse(queryRef.value())?.id).toBe('guest');
    });
  });

  it('retries a flaky program across the backoff await', async () => {
    let calls = 0;
    const flakyUser = craftGen(function* (userId: string) {
      calls += 1;
      if (calls < 3) return craftException({ _tag: 'FLAKY' });
      return { id: userId, name: 'Jane Doe', email: 'jane@doe.com' };
    });

    await runInCraftContext(async () => {
      const queryRef = craftUse(
        query('queryRef', {
          params: () => 'user-1',
          loader: function* ({ params }) {
            return yield* flakyUser(params).pipe(
              retry({ times: 3, backoff: 'exponential', delayMs: 5 }),
            );
          },
        }),
      );

      await vi.runAllTimersAsync();

      expect(calls).toBe(3);
      expect(craftUse(queryRef.status())).toBe('resolved');
      expect(craftUse(queryRef.value())?.id).toBe('user-1');
    });
  });
});
