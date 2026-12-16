import { Signal, signal, WritableSignal } from './host/craft-compat';
import { CraftResourceStatus } from './util/craft-resource-status';
import { afterRecomputation } from './after-recomputation';
import { signalSource } from './signal-source';
import { ReadonlySource } from './util/source.type';
import { Equal, Expect } from 'test-type';
import { mutation, MutationOutput } from './mutation';
import { craftException, CraftExceptionResult } from './craft-exception';
import { craftService } from './craft-service';
import { craftGen } from './craft-gen';
import { on$ } from './on$';
import { source$ } from './source$';
import type { ExtractDeps } from './branded-component/branded-component';
import type { GetServiceDependencies } from './craft-service';
import {
  provideFnWrapObserver,
  provideFnWrapper,
  type FnWrapper,
} from './fn-wrapper';
import { CraftHttpClient } from './craft-http-client';
import {
  injectMutationMethodRuntimeContext,
  type MutationMethodRuntimeContext,
} from './primitive-method-runtime-context';
import {
  providePrimitiveResourceRuntimeObserver,
  type PrimitiveResourceRuntimeContext,
} from './primitive-resource-runtime-context';
import { craftUse } from './craft-use';
import type {
  YieldableReactiveProperties,
  YieldableReactiveSignal,
  YieldableReactiveValue,
} from './reactive-read';
import { setupCraftServiceTest } from './setup-craft-service-test';
import { craftExpose } from './craft-primitive-gen';
import { withProviders } from './with-providers';
import { craftMethod } from './craft-method';

const runInCraftContext = <T>(fn: () => T): T =>
  setupCraftServiceTest().injector.run(fn);

type EmptyMutationExceptions = {
  hasException: Signal<boolean>;
  exceptions: Signal<{
    list: never[];
    params?: never;
    loader?: never;
  }>;
};

function removeMutate<T extends object>(resource: T): Omit<T, 'mutate'> {
  const { mutate: _mutate, ...rest } = resource as T & { mutate?: unknown };
  return rest as Omit<T, 'mutate'>;
}

describe('mutation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });
  it('should enable to define a mutation that can be call with the method', async () => {
    await runInCraftContext(async () => {
      const mutationInstance = craftUse(
        mutation('mutationInstance', {
          method: ({
            timeToWait,
            searchChange,
          }: {
            timeToWait: number;
            searchChange: string;
          }) => ({
            timeToWait,
            searchChange,
          }),
          loader: async ({ params: { timeToWait, searchChange } }) => {
            type ExpectTimeToWait = Expect<Equal<typeof timeToWait, number>>;
            type ExpectSearchChange = Expect<
              Equal<typeof searchChange, string>
            >;
            await new Promise((resolve) => setTimeout(resolve, timeToWait));
            return { searchChange };
          },
        }),
      );

      expect(craftUse(mutationInstance.status())).toBe('idle');
      mutationInstance.mutate({
        searchChange: 'test',
        timeToWait: 1000,
      });
      expect(craftUse(mutationInstance.status())).toBe('loading');
      await vi.runAllTimersAsync();
      expect(craftUse(mutationInstance.status())).toBe('resolved');
      expect(craftUse(mutationInstance.value())).toEqual({
        searchChange: 'test',
      });
    });
  });

  it('should enable to define async method bind to a source', async () => {
    await runInCraftContext(async () => {
      const searchSource = signalSource<{
        searchChange: string;
        timeToWait: number;
      }>('searchSource');
      const test = afterRecomputation(
        searchSource,
        (searchConfig) => searchConfig,
      );
      const result = test();
      const myMutation = craftUse(
        mutation('myMutation', {
          method: afterRecomputation(
            searchSource,
            (searchConfig) => searchConfig,
          ),
          loader: async ({ params: { timeToWait, searchChange } }) => {
            type ExpectTimeToWait = Expect<Equal<typeof timeToWait, number>>;
            type ExpectSearchChange = Expect<
              Equal<typeof searchChange, string>
            >;
            await new Promise((resolve) => setTimeout(resolve, timeToWait));
            return { searchChange };
          },
        }),
      );

      expect(craftUse(myMutation.status())).toBe('idle');
      expectTypeOf(myMutation.source).toEqualTypeOf<
        YieldableReactiveSignal<
          ReadonlySource<
            | {
                searchChange: string;
                timeToWait: number;
              }
            | undefined
          >,
          'source'
        >
      >();
      searchSource.set({
        searchChange: 'test',
        timeToWait: 1000,
      });
      await vi.advanceTimersByTimeAsync(100);
      expect(craftUse(myMutation.status())).toBe('loading');
      await vi.runAllTimersAsync();
      expect(craftUse(myMutation.status())).toBe('resolved');
      expect(craftUse(myMutation.value())).toEqual({ searchChange: 'test' });
    });
  });

  it('is triggered by a source$ passed directly as the method, not by on$(source, callback)', async () => {
    await runInCraftContext(async () => {
      const deleteUserSource = source$<
        { name: string; id: string },
        'deleteUserSource'
      >('deleteUserSource');

      craftUse(
        // @ts-expect-error TS2769 on$ is typed as a generator, method takes the source itself.
        mutation('deleteUserWithOn', {
          method: on$(deleteUserSource, (payload) => payload),
          loader: async ({ params: user }) => ({ id: (user as { id: string }).id }),
        }),
      );

      const deleteUser = craftUse(
        mutation('deleteUser', {
          method: deleteUserSource,
          loader: async ({ params: user }) => {
            type ExpectUser = Expect<
              Equal<typeof user, { name: string; id: string }>
            >;
            return { id: user.id };
          },
        }),
      );

      expect(craftUse(deleteUser.status())).toBe('idle');
      deleteUserSource.emit({ name: 'John', id: '5' });
      await vi.runAllTimersAsync();
      expect(craftUse(deleteUser.status())).toBe('resolved');
      expect(craftUse(deleteUser.value())).toEqual({ id: '5' });
    });
  });

  it('preserves the previous value while a new mutation is loading when configured', async () => {
    await runInCraftContext(async () => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (value: string) => value,
          preservePreviousValue: () => true,
          loader: async ({ params }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { value: params };
          },
        }),
      );

      mutationRef.mutate('first');
      await vi.runAllTimersAsync();
      expect(craftUse(mutationRef.value())).toEqual({ value: 'first' });

      mutationRef.mutate('second');
      expect(craftUse(mutationRef.status())).toBe('loading');
      expect(craftUse(mutationRef.value())).toEqual({ value: 'first' });

      await vi.runAllTimersAsync();
      expect(craftUse(mutationRef.value())).toEqual({ value: 'second' });
    });
  });

  it('should return undefined with value when status is error', async () => {
    await runInCraftContext(async () => {
      const mutationInstance = craftUse(
        mutation('mutationInstance', {
          method: (shouldFail: boolean) => shouldFail,
          loader: async ({ params: shouldFail }) => {
            if (shouldFail) {
              throw new Error('Test error');
            }
            return { success: true };
          },
        }),
      );

      expect(craftUse(mutationInstance.status())).toBe('idle');
      mutationInstance.mutate(true);
      expect(craftUse(mutationInstance.status())).toBe('loading');
      await vi.runAllTimersAsync();
      // A thrown (technical) error surfaces as the craft `'exception'` status.
      expect(craftUse(mutationInstance.status())).toBe('exception');
      expect(mutationInstance.hasValue()).toBe(false);

      // value should return undefined without throwing
      expect(craftUse(mutationInstance.value())).toBeUndefined();
    });
  });

  it('typing: tracks generator dependencies from method, loader and insertions', async () => {
    const { MutationParams } = craftService(
      { name: 'MutationParams', providedIn: 'global' },
      function* () {
        yield* craftExpose('mapUserId', (userId: string): string =>
          userId.trim(),
        );
      },
    );
    const { MutationApi } = craftService(
      { name: 'MutationApi', providedIn: 'global' },
      function* () {
        yield* craftExpose(
          'save',
          (userId: string): Promise<{ userId: string }> =>
            Promise.resolve({ userId }),
        );
      },
    );
    const { MutationTools } = craftService(
      { name: 'MutationTools', providedIn: 'global' },
      function* () {
        yield* craftExpose('label', (): string => 'save-user');
      },
    );

    runInCraftContext(() => {
      const mutationRef = craftUse(
        mutation(
          'mutationRef',
          {
            method: function* (userId: string) {
              const paramsMapper = yield* MutationParams();
              return paramsMapper.mapUserId(userId);
            },
            loader: function* ({ params }) {
              const api = yield* MutationApi();
              return api.save(params);
            },
          },
          function* () {
            const tools = yield* MutationTools();
            yield* craftExpose('mutationLabel', tools.label());
          },
        ),
      );

      expectTypeOf<ExtractDeps<typeof mutationRef>>().toEqualTypeOf<{
        MutationParams: GetServiceDependencies<typeof MutationParams>;
        MutationApi: GetServiceDependencies<typeof MutationApi>;
        MutationTools: GetServiceDependencies<typeof MutationTools>;
      }>();
    });
  });

  it('should resolve generator method, loader and insertions', async () => {
    const logs: string[] = [];
    const { MutationLoggerRuntime } = craftService(
      { name: 'MutationLoggerRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose('log', (message: string) => {
          logs.push(message);
        });
      },
    );
    const { MutationApiRuntime } = craftService(
      { name: 'MutationApiRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose(
          'save',
          async (userId: string): Promise<{ userId: string }> => ({
            userId,
          }),
        );
      },
    );

    await runInCraftContext(async () => {
      const mutationRef = craftUse(
        mutation(
          'mutationRef',
          {
            method: function* (userId: string) {
              const logger = yield* MutationLoggerRuntime();
              logger.log(`mutate:${userId}`);
              return userId;
            },
            loader: function* ({ params }) {
              const api = yield* MutationApiRuntime();
              return api.save(params);
            },
          },
          function* () {
            const logger = yield* MutationLoggerRuntime();
            logger.log('insert:init');
            yield* craftExpose('initialized', true);
          },
        ),
      );

      mutationRef.mutate('user-1');
      await vi.runAllTimersAsync();

      expect(mutationRef.initialized).toBe(true);
      expect(craftUse(mutationRef.value())).toEqual({ userId: 'user-1' });
      expect(logs).toEqual(['insert:init', 'mutate:user-1']);
    });
  });
});

describe('mutation types without identifier', () => {
  it('should infer correctly the types of mutation', async () => {
    runInCraftContext(() => {
      const { Mutations } = craftService(
        { name: 'Mutations', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            mutation('searchChange', {
              method: ({
                timeToWait,
                searchChange,
              }: {
                timeToWait: number;
                searchChange: string;
              }) => ({
                timeToWait,
                searchChange,
              }),
              loader: async ({ params: { timeToWait, searchChange } }) => {
                type ExpectTimeToWait = Expect<
                  Equal<typeof timeToWait, number>
                >;
                type ExpectSearchChange = Expect<
                  Equal<typeof searchChange, string>
                >;
                await new Promise((resolve) => setTimeout(resolve, timeToWait));
                return { searchChange };
              },
            }),
          );
          const filterChange = craftUse(
            mutation(
              'filterChange',
              {
                method: ({ filter }: { filter: string }) => ({
                  filter,
                }),
                loader: async ({ params: { filter } }) => {
                  await new Promise((resolve) => setTimeout(resolve, 1000));
                  return { filter };
                },
              },
              function* () {
                yield* craftExpose(
                  'additionalInsertion',
                  'injectedValue' as const,
                );
              },
            ),
          );

          yield* craftExpose('props', {
            searchChange: removeMutate(searchChange),
            filterChange: removeMutate(filterChange),
          });
          yield* craftExpose('methods', {
            mutateSearchChange: (args: {
              timeToWait: number;
              searchChange: string;
            }) => {
              searchChange.mutate(args);
              return args;
            },
            mutateFilterChange: (args: { filter: string }) => {
              filterChange.mutate(args);
              return args;
            },
          });
        },
      );

      const mutationsOutput = craftUse(Mutations());
      expect(mutationsOutput.props.searchChange.kind).toBe('mutation');

      type props = (typeof mutationsOutput)['props'];
      expectTypeOf<props>().toMatchTypeOf<
        YieldableReactiveProperties<{
          searchChange: {
            '~InternalType': 'Used to avoid TS type erasure';
            readonly value: Signal<
              | {
                  searchChange: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            readonly resourceParamsSrc: WritableSignal<
              NoInfer<{
                timeToWait: number;
                searchChange: string;
              }>
            >;
            type: 'resourceLike';
            kind: 'mutation';
          };
          filterChange: {
            '~InternalType': 'Used to avoid TS type erasure';
            readonly value: Signal<
              | {
                  filter: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            readonly resourceParamsSrc: WritableSignal<
              NoInfer<{
                filter: string;
              }>
            >;
            additionalInsertion: 'injectedValue';
            type: 'resourceLike';
            kind: 'mutation';
          };
        }>
      >();

      type methods = (typeof mutationsOutput)['methods'];
      expectTypeOf<methods>().toMatchTypeOf<
        {
          mutateSearchChange: (args: {
            timeToWait: number;
            searchChange: string;
          }) => {
            timeToWait: number;
            searchChange: string;
          };
        } & {
          mutateFilterChange: (args: { filter: string }) => {
            filter: string;
          };
        }
      >();
    });
  });

  it('should infer correctly the mutation bind to a source type, and not exposed the method bind to a source', async () => {
    runInCraftContext(() => {
      const searchSource = signalSource<{ searchChangeText: string }>(
        'searchSource',
      );
      const { Mutations } = craftService(
        { name: 'Mutations', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            mutation('searchChange', {
              method: afterRecomputation(searchSource, (searchChange) => {
                return searchChange;
              }),
              loader: async ({ params: { searchChangeText } }) => {
                type ExpectSearchChangeText = Expect<
                  Equal<typeof searchChangeText, string>
                >;
                await new Promise((resolve) => setTimeout(resolve, 1000));
                return { searchChangeText };
              },
            }),
          );
          const filterChange = craftUse(
            mutation(
              'filterChange',
              {
                method: ({ filter }: { filter: string }) => ({
                  filter,
                }),
                loader: async ({ params: { filter } }) => {
                  await new Promise((resolve) => setTimeout(resolve, 1000));
                  return { filter };
                },
              },
              function* () {
                yield* craftExpose(
                  'additionalInsertion',
                  'injectedValue' as const,
                );
              },
            ),
          );

          yield* craftExpose('props', {
            searchChange: removeMutate(searchChange),
            filterChange: removeMutate(filterChange),
          });
          yield* craftExpose('methods', {
            mutateFilterChange: (args: { filter: string }) => {
              filterChange.mutate(args);
              return args;
            },
          });
        },
      );

      const mutationsOutput = craftUse(Mutations());
      expect(mutationsOutput.props.filterChange.kind).toBe('mutation');

      type props = (typeof mutationsOutput)['props'];
      expectTypeOf<props>().toMatchTypeOf<
        YieldableReactiveProperties<{
          searchChange: {
            '~InternalType': 'Used to avoid TS type erasure';
            readonly value: Signal<
              | {
                  searchChangeText: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            readonly resourceParamsSrc: WritableSignal<
              NoInfer<
                | {
                    searchChangeText: string;
                  }
                | undefined
              >
            >;
            source: ReadonlySource<{
              searchChangeText: string;
            }>;
            type: 'resourceLike';
            kind: 'mutation';
          };
          filterChange: {
            '~InternalType': 'Used to avoid TS type erasure';
            readonly value: Signal<
              | {
                  filter: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            readonly resourceParamsSrc: WritableSignal<
              NoInfer<{
                filter: string;
              }>
            >;
            additionalInsertion: 'injectedValue';
            type: 'resourceLike';
            kind: 'mutation';
          };
        }>
      >();

      type methods = (typeof mutationsOutput)['methods'];
      //   ^?
      expectTypeOf<methods>().toEqualTypeOf<{
        mutateFilterChange: (args: { filter: string }) => {
          filter: string;
        };
      }>();
    });
  });

  it('should infer correctly the mutation bind to a method', async () => {
    runInCraftContext(() => {
      const _mutationsOutput = craftUse(
        mutation('_mutationsOutput', {
          method: (searchChange: string) => {
            return searchChange;
          },
          loader: async ({ params: searchChange }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { searchChange };
          },
        }),
      );
      expectTypeOf<typeof _mutationsOutput>().toMatchTypeOf<
        MutationOutput<
          {
            searchChange: string;
          },
          string,
          string,
          string,
          unknown,
          {},
          {
            params: never;
            loader: never;
          }
        >
      >();
    });
  });

  it('exposes mutate for an imperative method whose argument is unknown', async () => {
    runInCraftContext(() => {
      const mutationRef = craftUse(
        mutation('unknownArgMutation', {
          method: (value: unknown) => value,
          loader: async ({ params }) => ({ params }),
        }),
      );

      expectTypeOf(mutationRef.mutate).toBeFunction();
      mutationRef.mutate('value');
    });
  });

  it('should infer correctly the mutation bind to a source', async () => {
    runInCraftContext(() => {
      const searchSource = signalSource<{ searchChange: string }>(
        'searchSource',
      );

      const _mutationsOutput = craftUse(
        mutation('_mutationsOutput', {
          method: afterRecomputation(searchSource, (searchChange) => {
            return searchChange;
          }),
          loader: async ({ params: searchChange }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { searchChangeResult: searchChange.searchChange };
          },
        }),
      );
      expectTypeOf<typeof _mutationsOutput>().toMatchTypeOf<
        MutationOutput<
          {
            searchChangeResult: string;
          },
          | {
              searchChange: string;
            }
          | undefined,
          unknown,
          {
            searchChange: string;
          },
          unknown,
          {},
          {
            params: never;
            loader: never;
          }
        >
      >();
    });
  });
});

describe('mutation types with identifier', () => {
  it('selectOrCreate returns an idle resource without changing select', async () => {
    runInCraftContext(() => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (id: string) => id,
          identifier: (id) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      expect(mutationRef.select('missing')).toBeUndefined();

      const selected = mutationRef.selectOrCreate('missing');
      expect(selected).toBeDefined();
      expect(craftUse(selected.status())).toBe('idle');
      expect(mutationRef.select('missing')).toBeDefined();
    });
  });

  it('should infer correctly the types of mutation', async () => {
    runInCraftContext(() => {
      const { Mutations } = craftService(
        { name: 'Mutations', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            mutation('searchChange', {
              method: ({
                timeToWait,
                searchChange,
              }: {
                timeToWait: number;
                searchChange: string;
              }) => ({
                timeToWait,
                searchChange,
              }),
              identifier: (params) => params.searchChange,
              loader: async ({ params: { timeToWait, searchChange } }) => {
                type ExpectTimeToWait = Expect<
                  Equal<typeof timeToWait, number>
                >;
                type ExpectSearchChange = Expect<
                  Equal<typeof searchChange, string>
                >;
                await new Promise((resolve) => setTimeout(resolve, timeToWait));
                return { searchChange };
              },
            }),
          );
          const filterChange = craftUse(
            mutation(
              'filterChange',
              {
                method: ({ filter }: { filter: string }) => ({
                  filter,
                }),
                loader: async ({ params: { filter } }) => {
                  await new Promise((resolve) => setTimeout(resolve, 1000));
                  return { filter };
                },
              },
              function* () {
                yield* craftExpose(
                  'additionalInsertion',
                  'injectedValue' as const,
                );
              },
            ),
          );

          yield* craftExpose('props', {
            searchChange: removeMutate(searchChange),
            filterChange: removeMutate(filterChange),
          });
          yield* craftExpose('methods', {
            mutateSearchChange: (args: {
              timeToWait: number;
              searchChange: string;
            }) => {
              searchChange.mutate(args);
              return args;
            },
            mutateFilterChange: (args: { filter: string }) => {
              filterChange.mutate(args);
              return args;
            },
          });
        },
      );

      const mutationsOutput = craftUse(Mutations());
      expect(mutationsOutput.props.searchChange.kind).toBe('mutation');

      type props = (typeof mutationsOutput)['props'];
      type s = props['searchChange'];

      const search = {} as ReturnType<s['select']>;
      expectTypeOf(search).toMatchTypeOf<
        | {
            readonly value: Signal<
              | {
                  searchChange: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue(): boolean;
          }
        | undefined
      >();

      type f = props['filterChange'];
      //.  ^?

      const filter = {} as f;
      expectTypeOf<typeof filter>().toMatchTypeOf<
        YieldableReactiveProperties<{
          '~InternalType': 'Used to avoid TS type erasure';
          readonly value: Signal<
            | {
                filter: string;
              }
            | undefined
          >;
          readonly status: Signal<CraftResourceStatus>;
          readonly isLoading: Signal<boolean>;
          hasValue: () => boolean;
          readonly resourceParamsSrc: WritableSignal<
            NoInfer<{
              filter: string;
            }>
          >;
          additionalInsertion: 'injectedValue';
          type: 'resourceLike';
          kind: 'mutation';
        }>
      >();

      type methods = (typeof mutationsOutput)['methods'];
      expectTypeOf<methods>().toMatchTypeOf<
        {
          mutateSearchChange: (args: {
            timeToWait: number;
            searchChange: string;
          }) => {
            timeToWait: number;
            searchChange: string;
          };
        } & {
          mutateFilterChange: (args: { filter: string }) => {
            filter: string;
          };
        }
      >();
    });
  });

  it('should infer correctly the mutation bind to a source type, and not exposed the method bind to a source', async () => {
    runInCraftContext(() => {
      const searchSource = signalSource<{ searchChangeText: string }>(
        'searchSource',
      );
      const { Mutations } = craftService(
        { name: 'Mutations', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            mutation('searchChange', {
              method: afterRecomputation(searchSource, (searchChange) => {
                return searchChange;
              }),
              identifier: (params) => params.searchChangeText,
              loader: async ({ params: { searchChangeText } }) => {
                type ExpectSearchChangeText = Expect<
                  Equal<typeof searchChangeText, string>
                >;
                await new Promise((resolve) => setTimeout(resolve, 1000));
                return { searchChangeText };
              },
            }),
          );
          const filterChange = craftUse(
            mutation(
              'filterChange',
              {
                method: ({ filter }: { filter: string }) => ({
                  filter,
                }),
                loader: async ({ params: { filter } }) => {
                  await new Promise((resolve) => setTimeout(resolve, 1000));
                  return { filter };
                },
              },
              function* () {
                yield* craftExpose(
                  'additionalInsertion',
                  'injectedValue' as const,
                );
              },
            ),
          );

          yield* craftExpose('props', {
            searchChange: removeMutate(searchChange),
            filterChange: removeMutate(filterChange),
          });
          yield* craftExpose('methods', {
            mutateFilterChange: (args: { filter: string }) => {
              filterChange.mutate(args);
              return args;
            },
          });
        },
      );

      const mutationsOutput = craftUse(Mutations());

      type props = (typeof mutationsOutput)['props'];
      const search = mutationsOutput.props.searchChange.select('test');
      expectTypeOf(search).toMatchTypeOf<
        | {
            readonly value: Signal<
              | {
                  searchChangeText: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue(): boolean;
          }
        | undefined
      >();

      const filter = mutationsOutput.props.filterChange;
      expectTypeOf<typeof filter>().toMatchTypeOf<
        YieldableReactiveProperties<{
          '~InternalType': 'Used to avoid TS type erasure';
          readonly value: Signal<
            | {
                filter: string;
              }
            | undefined
          >;
          readonly status: Signal<CraftResourceStatus>;
          readonly isLoading: Signal<boolean>;
          hasValue: () => boolean;
          readonly resourceParamsSrc: WritableSignal<
            NoInfer<{
              filter: string;
            }>
          >;
          additionalInsertion: 'injectedValue';
          type: 'resourceLike';
          kind: 'mutation';
        }>
      >();

      type methods = (typeof mutationsOutput)['methods'];
      //   ^?
      expectTypeOf<methods>().toEqualTypeOf<{
        mutateFilterChange: (args: { filter: string }) => {
          filter: string;
        };
      }>();

      expectTypeOf<props>().toBeObject();
    });
  });

  it('should infer correctly the mutation bind to a method', async () => {
    runInCraftContext(() => {
      const _mutationsOutput = craftUse(
        mutation('_mutationsOutput', {
          method: (searchChange: string) => {
            return searchChange;
          },
          identifier: (searchChange) => searchChange,
          loader: async ({ params: searchChange }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { searchChange };
          },
        }),
      );
      const _entity = _mutationsOutput.select('test');
      expectTypeOf<typeof _entity>().toMatchTypeOf<
        | {
            readonly value: Signal<
              | {
                  searchChange: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue(): boolean;
          }
        | undefined
      >();
    });
  });

  it('should infer correctly the mutation bind to a source', async () => {
    runInCraftContext(() => {
      const searchSource = signalSource<{ searchChange: string }>(
        'searchSource',
      );

      const _mutationsOutput = craftUse(
        mutation('_mutationsOutput', {
          method: afterRecomputation(searchSource, (searchChange) => {
            return searchChange;
          }),
          identifier: (params) => params.searchChange,
          loader: async ({ params: searchChange }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { searchChangeResult: searchChange.searchChange };
          },
        }),
      );

      const selected = _mutationsOutput.select('test');
      expectTypeOf(
        selected ? craftUse(selected.value()) : undefined,
      ).toEqualTypeOf<{ searchChangeResult: string } | undefined>();
    });
  });
});

describe('mutation exceptions', () => {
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
        mutation(
          'save',
          {
            method: (value: string) =>
              shouldFail()
                ? craftException(
                    { _tag: 'INVALID_USER_ID_Param' },
                    { reason: 'missing' as const },
                  )
                : value,
            loader: async ({ params }) => {
              return shouldFail()
                ? craftException(
                    { _tag: 'INVALID_USER_ID_Loader' },
                    { reason: 'missing' as const },
                  )
                : {
                    id: params,
                    name: 'John Doe',
                    email: 'test@a.com',
                  };
            },
          },
          function* ({ exceptions, hasException, state }) {
            const _state = yield* state();
            expectTypeOf(_state).toEqualTypeOf<{
              id: string;
              name: string;
              email: string;
            }>();
            const _exceptions4 = yield* exceptions();
            expectTypeOf(_exceptions4).toEqualTypeOf<{
              list: (
                | CraftExceptionResult<
                    {
                      _tag: 'INVALID_USER_ID_Param';
                      scope: 'params';
                    },
                    {
                      reason: 'missing';
                    }
                  >
                | CraftExceptionResult<
                    {
                      _tag: 'INVALID_USER_ID_Loader';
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
                      _tag: 'INVALID_USER_ID_Param';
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
                      _tag: 'INVALID_USER_ID_Loader';
                      scope: 'loader';
                    },
                    {
                      reason: 'missing';
                    }
                  >
                | undefined;
            }>();
            const _hasException = yield* hasException();
            expectTypeOf(_hasException).toEqualTypeOf<boolean>();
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

  describe('insertion context exceptions, aligned on a query', () => {
    it('reads hasException and exceptions from an insertion, with typed codes', async () => {
      await runInCraftContext(async () => {
        const save = craftUse(
          mutation(
            'save',
            {
              method: (value: string) =>
                value.length < 3
                  ? craftException(
                      { _tag: 'TOO_SHORT' },
                      { min: 3, received: value.length },
                    )
                  : value,
              loader: async ({ params }) =>
                params === 'forbidden'
                  ? craftException(
                      { _tag: 'FORBIDDEN', scope: 'loader' },
                      { from: 'loader' as const },
                    )
                  : { id: params },
            },
            function* ({ hasException, exceptions }) {
              yield* craftMethod('failure', function* () {
                const failed = yield* hasException();
                const current = yield* exceptions();
                expectTypeOf(failed).toEqualTypeOf<boolean>();
                expectTypeOf(current.params?.TOO_SHORT).toEqualTypeOf<
                  { min: number; received: number } | undefined
                >();
                expectTypeOf(current.loader?.FORBIDDEN).toEqualTypeOf<
                  { from: 'loader' } | undefined
                >();
                return {
                  failed,
                  tooShort: current.params?.TOO_SHORT,
                  forbidden: current.loader?.FORBIDDEN,
                  count: current.list.length,
                };
              });
            },
          ),
        );

        expect(craftUse(save.failure())).toEqual({
          failed: false,
          tooShort: undefined,
          forbidden: undefined,
          count: 0,
        });

        save.mutate('ab');
        await vi.runAllTimersAsync();
        expect(craftUse(save.failure())).toEqual({
          failed: true,
          tooShort: { min: 3, received: 2 },
          forbidden: undefined,
          count: 1,
        });

        save.mutate('forbidden');
        await vi.runAllTimersAsync();
        expect(craftUse(save.failure())).toEqual({
          failed: true,
          tooShort: undefined,
          forbidden: { from: 'loader' },
          count: 1,
        });

        save.mutate('fine');
        await vi.runAllTimersAsync();
        expect(craftUse(save.failure()).failed).toBe(false);
      });
    });
  });

  describe('insertion context exceptions with an identifier', () => {
    it('reads hasException and the loader exceptions by identifier', async () => {
      await runInCraftContext(async () => {
        const save = craftUse(
          mutation(
            'save',
            {
              method: (value: string) => value,
              identifier: (id) => id,
              loader: async ({ params }) =>
                params === 'forbidden'
                  ? craftException(
                      { _tag: 'FORBIDDEN', scope: 'loader' },
                      { from: 'loader' as const },
                    )
                  : { id: params },
            },
            function* ({ hasException, exceptions }) {
              yield* craftMethod('failure', function* () {
                const failed = yield* hasException();
                const current = yield* exceptions();
                expectTypeOf(failed).toEqualTypeOf<boolean>();
                return {
                  failed,
                  forbidden: current.loader['forbidden']?.FORBIDDEN,
                  count: current.list.length,
                };
              });
            },
          ),
        );

        save.mutate('forbidden');
        await vi.runAllTimersAsync();
        expect(craftUse(save.failure())).toEqual({
          failed: true,
          forbidden: { from: 'loader' },
          count: 1,
        });
      });
    });
  });

  it('typing: captures exception returned by method and loader', async () => {
    await runInCraftContext(async () => {
      const shouldFail = signal(true);
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (value: string) =>
            shouldFail()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : value,
          loader: async ({ params }) => {
            return shouldFail()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : {
                  id: params,
                };
          },
        }),
      );

      mutationRef.mutate('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(mutationRef.exceptions()).list).toEqualTypeOf<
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

  it('typing: a generator loader that returns a promise cannot return an exception itself, craftGen can', async () => {
    await runInCraftContext(async () => {
      craftUse(
        mutation('asyncLoader', {
          method: (value: string) => value,
          loader: async ({ params }) => {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params };
          },
        }),
      );

      // Returning a plain value next to the exception is inferred whole.
      craftUse(
        mutation('plainGeneratorLoader', {
          method: (value: string) => value,
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params };
          },
        }),
      );

      // TS2769: the promise member of the generator's result is inferred as
      // the state alone, so the exception beside it is refused.
      craftUse(
        mutation('promiseGeneratorLoader', {
          method: (value: string) => value,
          // @ts-expect-error TS2769 No overload matches: use a craftGen, see below.
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return Promise.resolve({ id: params });
          },
        }),
      );

      const loadUser = craftGen(function* (id: string) {
        if (!id) return craftException({ _tag: 'EMPTY_ID' });
        return Promise.resolve({ id });
      });
      const viaCraftGen = craftUse(
        mutation('craftGenLoader', {
          method: (value: string) => value,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        }),
      );

      expectTypeOf(
        craftUse(viaCraftGen.exceptions()).list,
      ).toEqualTypeOf<
        CraftExceptionResult<{ _tag: 'EMPTY_ID'; scope: 'loader' }, undefined>[]
      >();
    });
  });

  it('typing with identifier: captures exception returned by method and loader', async () => {
    await runInCraftContext(async () => {
      const shouldFailMethod = signal(true);
      const shouldFailLoader = signal(true);

      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (value: string) =>
            shouldFailMethod()
              ? craftException(
                  { _tag: 'INVALID_USER_ID' },
                  { reason: 'missing' as const },
                )
              : value,
          identifier: (id) => id,
          loader: async ({ params }) => {
            return shouldFailLoader()
              ? craftException(
                  {
                    _tag: 'API_ERROR',
                  },
                  { reason: 'missing user' as const },
                )
              : {
                  id: params,
                };
          },
        }),
      );

      mutationRef.mutate('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(mutationRef.exceptions()).list).toEqualTypeOf<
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
                identifier: string;
              },
              {
                reason: 'missing user';
              }
            >
        )[]
      >();

      expectTypeOf(craftUse(mutationRef.exceptions()).params).toEqualTypeOf<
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

      expectTypeOf(craftUse(mutationRef.exceptions()).loader).toEqualTypeOf<
        Partial<
          Record<
            string,
            CraftExceptionResult<
              {
                _tag: 'API_ERROR';
                scope: 'loader';
                identifier: string;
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

  it('typing with identifier: return a select exceptions for an identifier', async () => {
    await runInCraftContext(async () => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (value: string) => value,
          identifier: (id) => id,
          loader: async () =>
            craftException(
              {
                _tag: 'API_ERROR',
              },
              { reason: 'missing' as const },
            ),
        }),
      );

      mutationRef.mutate('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(mutationRef.exceptions()).loader).toEqualTypeOf<
        Partial<
          Record<
            string,
            CraftExceptionResult<
              {
                _tag: 'API_ERROR';
                scope: 'loader';
                identifier: string;
              },
              {
                reason: 'missing';
              }
            >
          >
        >
      >();

      expectTypeOf(
        mutationRef.select('')
          ? craftUse(mutationRef.select('')!.exceptions()).loader
          : undefined,
      ).toEqualTypeOf<
        | CraftExceptionResult<
            {
              _tag: 'API_ERROR';
              scope: 'loader';
              identifier: string;
            },
            {
              reason: 'missing';
            }
          >
        | undefined
      >();
    });
  });

  it('typing with identifier: return a select exceptions for an identifier', async () => {
    await runInCraftContext(async () => {
      const failed = signal(true);
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (value: string) => value,
          identifier: (id) => id,
          loader: async () =>
            failed()
              ? craftException(
                  {
                    _tag: 'API_ERROR',
                  },
                  { reason: 'missing' as const },
                )
              : craftException(
                  {
                    _tag: 'HTTP_ERROR',
                  },
                  { reason: 'disconnected' as const },
                ),
        }),
      );

      mutationRef.mutate('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(mutationRef.exceptions()).loader).toEqualTypeOf<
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
                  reason: 'missing';
                }
              >
            | CraftExceptionResult<
                {
                  _tag: 'HTTP_ERROR';
                  scope: 'loader';
                  identifier: string;
                },
                {
                  reason: 'disconnected';
                }
              >
          >
        >
      >();

      expectTypeOf(
        mutationRef.select('')
          ? craftUse(mutationRef.select('')!.exceptions()).loader?._tag
          : undefined,
      ).toEqualTypeOf<'API_ERROR' | 'HTTP_ERROR' | undefined>();
    });
  });

  it('captures exception returned by method and does not trigger loader', async () => {
    await runInCraftContext(async () => {
      const loader = vi.fn(async ({ params }: { params: string }) => ({
        id: params,
      }));

      const mutationRef = craftUse(
        mutation('mutationRef', {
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

      mutationRef.mutate('ab');
      await vi.runAllTimersAsync();

      expect(loader).not.toHaveBeenCalled();
      expect(craftUse(mutationRef.resourceParamsSrc())).toBeUndefined();
      expect(craftUse(mutationRef.hasException())).toBe(true);
      expect(
        craftUse(mutationRef.exceptions()).params?.SEARCH_TERM_TOO_SHORT,
      ).toEqual({
        min: 3,
        received: 2,
      });
    });
  });

  it('captures exception returned by loader without exposing a value', async () => {
    await runInCraftContext(async () => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (value: string) => value,
          loader: async () =>
            craftException(
              { _tag: 'INVALID_USER_ID', scope: 'loader' },
              { from: 'loader' as const },
            ),
        }),
      );

      mutationRef.mutate('user-1');
      await vi.runAllTimersAsync();

      expect(
        craftUse(mutationRef.exceptions()).loader?.INVALID_USER_ID,
      ).toEqual({
        from: 'loader',
      });
      expect(craftUse(mutationRef.value())).toBeUndefined();
      expect(craftUse(mutationRef.hasException())).toBe(true);
    });
  });

  it('keeps method exceptions global in parallel mutation', async () => {
    await runInCraftContext(async () => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (id: 'A' | 'B') =>
            craftException({ _tag: 'INVALID_ID' }, { params: id }),
          identifier: (id) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      mutationRef.mutate('A');
      await vi.runAllTimersAsync();

      expect(craftUse(mutationRef.exceptions()).params?.payload).toEqual({
        params: 'A',
      });
      expect(craftUse(mutationRef.exceptions()).loader).toEqual({});
    });
  });
});

describe('mutation — providers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exposes the mutation runtime context to insertion method wrappers', async () => {
    let runtimeContext: MutationMethodRuntimeContext | undefined;
    let observedRuntimeContext: MutationMethodRuntimeContext | undefined;
    const runtimeContextWrapper = provideFnWrapper(
      'Warning: dependency injection here is not type-safe and may fail at runtime',
      function* (factory, thisArg, args) {
        runtimeContext = injectMutationMethodRuntimeContext() ?? runtimeContext;
        return yield* factory.apply(thisArg, args);
      },
    );

    runInCraftContext(() => {
      const mutationRef = craftUse(
        mutation(
          'mutationRef',
          {
            method: (id: string) => id,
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
                injectMutationMethodRuntimeContext() ?? observedRuntimeContext;
            }),
          ]),
        ),
      );

      expect(observedRuntimeContext?.kind).toBe('mutation');
      mutationRef.initialize();

      expect(runtimeContext?.kind).toBe('mutation');
      expect(runtimeContext?.get()).toEqual({ count: 1 });
      expect(runtimeContext?.originalSource).toContain('count: 1');
      runtimeContext?.set({ count: 10 });
      expect(runtimeContext?.get()).toEqual({ count: 10 });
    });
  });

  it('exposes the mutation resource context to runtime observers', async () => {
    let resourceContext: PrimitiveResourceRuntimeContext | undefined;

    runInCraftContext(() => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: (id: string) => id,
          loader: async () => ({ count: 0 }),
        }).pipe(
          withProviders(() => [
            providePrimitiveResourceRuntimeObserver((context) => {
              resourceContext = context;
            }),
          ]),
        ),
      );

      expect(resourceContext?.kind).toBe('mutation');
      expect(resourceContext?.grouped).toBe(false);
      resourceContext?.set({ count: 1 });
      resourceContext?.patch(() => ({ count: 2 }));
      expect(resourceContext?.get()).toEqual({ count: 2 });
      expect(craftUse(mutationRef.value())).toEqual({ count: 2 });
    });
  });

  it('providers are applied to mutation method generator', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('method');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    await runInCraftContext(async () => {
      const mutationRef = craftUse(
        mutation('mutationRef', {
          method: function* (id: string) {
            return id;
          },
          loader: async ({ params }) => ({ id: params }),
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
      mutationRef.mutate('user-1');
      await vi.runAllTimersAsync();
      expect(callLog).toContain('method');
    });
  });

  it('providers scoped to one mutation do not affect a sibling mutation', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('called');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    await runInCraftContext(async () => {
      const withProvider = craftUse(
        mutation('withProvider', {
          method: function* (id: string) {
            return id;
          },
          loader: async ({ params }) => ({ id: params }),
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
        mutation('withoutProvider', {
          method: function* (id: string) {
            return id;
          },
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      withoutProvider.mutate('x');
      await vi.runAllTimersAsync();
      expect(callLog).toEqual([]);

      withProvider.mutate('x');
      await vi.runAllTimersAsync();
      expect(callLog).toContain('called');
    });
  });

  it('typing: mutation accepts BrandedServiceProvider in providers without type errors', async () => {
    const { MethodService, provideMethodService } = craftService(
      { name: 'MethodService', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('getValue', () => 42);
      },
    );

    setupCraftServiceTest(
      MethodService,
      {},
      {
        providers: [provideMethodService()],
      },
    ).injector.run(() => {
      const withoutProviders = craftUse(
        mutation('withoutProviders', {
          params: function* () {
            yield* MethodService();
            return 'user-1';
          },
          loader: async ({ params }) => ({ id: params }),
        }),
      );
      type WithoutDeps = ExtractDeps<typeof withoutProviders>;
      expectTypeOf<
        'MethodService' extends keyof WithoutDeps ? true : false
      >().toEqualTypeOf<true>();

      // Verify mutation accepts providers without type errors
      const scoped = craftUse(
        mutation('withProviders', {
          params: () => 'user-1',
          loader: async ({ params }) => ({ id: params }),
        }).pipe(withProviders(() => [provideMethodService()])),
      );
      expectTypeOf(scoped.hasValue).toBeFunction();
    });
  });

  it('should accepts this', async () => {
    runInCraftContext(() => {
      const registerPizzeriaOwner = craftUse(
        mutation('registerPizzeriaOwner', {
          method: ({
            email,
            password,
          }: {
            email: string;
            password: string;
          }) => ({
            email,
            password,
          }),
          loader: function* ({ params }) {
            return yield* CraftHttpClient.post(({ response }) => ({
              url: '/api/pizzeria-owners',
              payload: params,
              success: response<{ id: string }>(),
            }));
          },
        }),
      );
    });
  });

  it('typing: loader generator can return null or primitive sync values', async () => {
    runInCraftContext(() => {
      const withNull = craftUse(
        mutation('withNull', {
          method: (id: string) => id,
          loader: function* () {
            return null;
          },
        }),
      );
      expectTypeOf(withNull.value).toMatchTypeOf<
        YieldableReactiveValue<null | undefined>
      >();

      const withString = craftUse(
        mutation('withString', {
          method: (id: string) => id,
          loader: function* () {
            return 'result';
          },
        }),
      );
      expectTypeOf(withString.value).toMatchTypeOf<
        YieldableReactiveValue<string | undefined>
      >();
    });
  });
});
