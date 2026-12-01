import {
  Signal,
  signal,
} from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { asyncProcess } from './async-process';
import { CraftResourceStatus } from './util/craft-resource-status';
import { afterRecomputation } from './after-recomputation';
import { signalSource } from './signal-source';
import { ReadonlySource } from './util/source.type';
import { craftException, CraftExceptionResult } from './craft-exception';
import { craftService } from './craft-service';
import type { ExtractDeps } from './branded-component/branded-component';
import type { GetServiceDependencies } from './craft-service';
import {
  provideFnWrapObserver,
  provideFnWrapper,
  type FnWrapper,
} from './fn-wrapper';
import {
  injectAsyncProcessMethodRuntimeContext,
  type AsyncProcessMethodRuntimeContext,
} from './primitive-method-runtime-context';
import {
  providePrimitiveResourceRuntimeObserver,
  type PrimitiveResourceRuntimeContext,
} from './primitive-resource-runtime-context';
import { craftUse } from './craft-use';
import type {
  YieldableReactiveProperties,
  YieldableReactiveSignal,
} from './reactive-read';
import { craftExpose } from './craft-primitive-gen';
import { craftMethod } from './craft-method';

type EmptyAsyncProcessExceptions = {
  hasException: Signal<boolean>;
  exception: Signal<undefined>;
  exceptions: Signal<{
    list: never[];
    params?: never;
    loader?: never;
  }>;
};

function removeMethod<T extends object>(resource: T): Omit<T, 'method'> {
  const { method: _method, ...rest } = resource as T & { method?: unknown };
  return rest as Omit<T, 'method'>;
}

describe('AsyncProcess', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });
  it('should enable to define async method and be called with a method', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const myAsyncProcess = craftUse(
        asyncProcess('myAsyncProcess', {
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
            expectTypeOf(searchChange).toEqualTypeOf<string>();
            expectTypeOf(timeToWait).toEqualTypeOf<number>();
            await new Promise((resolve) => setTimeout(resolve, timeToWait));
            return { searchChange };
          },
        }),
      );

      expect(craftUse(myAsyncProcess.status())).toBe('idle');
      myAsyncProcess.method({
        searchChange: 'test',
        timeToWait: 1000,
      });
      expect(craftUse(myAsyncProcess.status())).toBe('loading');
      await vi.runAllTimersAsync();
      expect(craftUse(myAsyncProcess.status())).toBe('resolved');
      expect(craftUse(myAsyncProcess.value())).toEqual({
        searchChange: 'test',
      });
    });
  });

  it('should enable to define async method bind to a source', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const searchSource = signalSource<{
        searchChange: string;
        timeToWait: number;
      }>('searchSource');
      const myAsyncProcess = craftUse(
        asyncProcess('myAsyncProcess', {
          method: afterRecomputation(
            searchSource,
            (searchConfig) => searchConfig,
          ),
          loader: async ({ params: { timeToWait, searchChange } }) => {
            expectTypeOf(timeToWait).toEqualTypeOf<number>();
            expectTypeOf(searchChange).toEqualTypeOf<string>();
            await new Promise((resolve) => setTimeout(resolve, timeToWait));
            return { searchChange };
          },
        }),
      );

      expect(craftUse(myAsyncProcess.status())).toBe('idle');
      expectTypeOf(myAsyncProcess.source).toEqualTypeOf<
        YieldableReactiveSignal<
          ReadonlySource<{
            searchChange: string;
            timeToWait: number;
          }>,
          'source'
        >
      >();
      searchSource.set({
        searchChange: 'test',
        timeToWait: 1000,
      });

      await vi.advanceTimersByTimeAsync(100);
      expect(craftUse(myAsyncProcess.status())).toBe('loading');
      await vi.runAllTimersAsync();
      expect(craftUse(myAsyncProcess.status())).toBe('resolved');
      expect(craftUse(myAsyncProcess.value())).toEqual({
        searchChange: 'test',
      });
    });
  });

  it('preserves the previous value while a new async process is loading when configured', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const processRef = craftUse(
        asyncProcess('processRef', {
          method: (value: string) => value,
          preservePreviousValue: () => true,
          loader: async ({ params }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { value: params };
          },
        }),
      );

      processRef.method('first');
      await vi.runAllTimersAsync();
      expect(craftUse(processRef.value())).toEqual({ value: 'first' });

      processRef.method('second');
      expect(craftUse(processRef.status())).toBe('loading');
      expect(craftUse(processRef.value())).toEqual({ value: 'first' });

      await vi.runAllTimersAsync();
      expect(craftUse(processRef.value())).toEqual({ value: 'second' });
    });
  });

  it('should return undefined with value when status is error', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const myAsyncProcess = craftUse(
        asyncProcess('myAsyncProcess', {
          method: (shouldFail: boolean) => shouldFail,
          loader: async ({ params: shouldFail }) => {
            if (shouldFail) {
              throw new Error('Test error');
            }
            return { success: true };
          },
        }),
      );

      expect(craftUse(myAsyncProcess.status())).toBe('idle');
      myAsyncProcess.method(true);
      expect(craftUse(myAsyncProcess.status())).toBe('loading');
      await vi.runAllTimersAsync();
      // A thrown (technical) error surfaces as the craft `'exception'` status
      // without a business `craftException`.
      expect(craftUse(myAsyncProcess.status())).toBe('exception');
      expect(craftUse(myAsyncProcess.hasException())).toBe(false);
      expect(myAsyncProcess.hasValue()).toBe(false);

      // value should return undefined without throwing
      expect(craftUse(myAsyncProcess.value())).toBeUndefined();
    });
  });

  it('typing: tracks generator dependencies from method, loader and insertions', () => {
    const { AsyncParams } = craftService(
      { name: 'AsyncParams', providedIn: 'global' },
      function* () {
        yield* craftExpose('normalize', (userId: string): string => userId.trim());
      },
    );
    const { AsyncApi } = craftService(
      { name: 'AsyncApi', providedIn: 'global' },
      function* () {
        yield* craftExpose('load', (userId: string): Promise<{ userId: string }> =>
          Promise.resolve({ userId }));
      },
    );
    const { AsyncTools } = craftService(
      { name: 'AsyncTools', providedIn: 'global' },
      function* () {
        yield* craftExpose('key', (): string => 'async-user');
      },
    );

    CraftTestBed.runInInjectionContext(() => {
      const asyncRef = craftUse(
        asyncProcess(
          'asyncRef',
          {
            method: function* (userId: string) {
              const params = yield* AsyncParams();
              return params.normalize(userId);
            },
            loader: function* ({ params }) {
              const api = yield* AsyncApi();
              return api.load(params);
            },
          },
          function* () {
            const tools = yield* AsyncTools();
            yield* craftExpose('processKey', tools.key());
          },
        ),
      );

      expectTypeOf<ExtractDeps<typeof asyncRef>>().toEqualTypeOf<{
        AsyncParams: GetServiceDependencies<typeof AsyncParams>;
        AsyncApi: GetServiceDependencies<typeof AsyncApi>;
        AsyncTools: GetServiceDependencies<typeof AsyncTools>;
      }>();
    });
  });

  it('should resolve generator method, loader and insertions', async () => {
    const logs: string[] = [];
    const { AsyncLoggerRuntime } = craftService(
      { name: 'AsyncLoggerRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose('log', (message: string) => {
          logs.push(message);
        });
      },
    );
    const { AsyncApiRuntime } = craftService(
      { name: 'AsyncApiRuntime', providedIn: 'global' },
      function* () {
        yield* craftExpose('load', async (userId: string): Promise<{ userId: string }> => ({
          userId,
        }));
      },
    );

    await CraftTestBed.runInInjectionContext(async () => {
      const asyncRef = craftUse(
        asyncProcess(
          'asyncRef',
          {
            method: function* (userId: string) {
              const logger = yield* AsyncLoggerRuntime();
              logger.log(`async:${userId}`);
              return userId;
            },
            loader: function* ({ params }) {
              const api = yield* AsyncApiRuntime();
              return api.load(params);
            },
          },
          function* () {
            const logger = yield* AsyncLoggerRuntime();
            logger.log('insert:init');
            yield* craftExpose('initialized', true);
          },
        ),
      );

      asyncRef.method('user-4');
      await vi.runAllTimersAsync();

      expect(asyncRef.initialized).toBe(true);
      expect(craftUse(asyncRef.value())).toEqual({ userId: 'user-4' });
      expect(logs).toEqual(['insert:init', 'async:user-4']);
    });
  });
});

describe('AsyncProcess types without identifier', () => {
  it('should infer correctly the types of AsyncProcess', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const { AsyncProcessOutput } = craftService(
        { name: 'AsyncProcessOutput', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            asyncProcess('searchChange', {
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
                expectTypeOf(timeToWait).toEqualTypeOf<number>();
                expectTypeOf(searchChange).toEqualTypeOf<string>();
                await new Promise((resolve) => setTimeout(resolve, timeToWait));
                return { searchChange };
              },
            }),
          );
          const filterChange = craftUse(
            asyncProcess(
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
            searchChange: removeMethod(searchChange),
            filterChange: removeMethod(filterChange),
          });
          yield* craftExpose('methods', {
            setSearchChange: (args: {
              timeToWait: number;
              searchChange: string;
            }) => {
              searchChange.method(args);
              return args;
            },
            setFilterChange: (args: { filter: string }) => {
              filterChange.method(args);
              return args;
            },
          });
        },
      );

      const asyncProcessOutput = craftUse(AsyncProcessOutput());
      expect(
        craftUse(asyncProcessOutput.props.searchChange.hasException()),
      ).toBe(false);

      type props = (typeof asyncProcessOutput)['props'];
      expectTypeOf<props>().toMatchTypeOf<
        YieldableReactiveProperties<{
          searchChange: {
            readonly value: Signal<
              | {
                  searchChange: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            hasException: Signal<boolean>;
            exception: Signal<undefined>;
            exceptions: Signal<{
              list: never[];
              params?: never;
              loader?: never;
            }>;
          };
          filterChange: {
            readonly value: Signal<
              | {
                  filter: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            additionalInsertion: 'injectedValue';
            hasException: Signal<boolean>;
            exception: Signal<undefined>;
            exceptions: Signal<{
              list: never[];
              params?: never;
              loader?: never;
            }>;
          };
        }>
      >();

      type methods = (typeof asyncProcessOutput)['methods'];
      expectTypeOf<methods>().toEqualTypeOf<{
        setSearchChange: (args: {
          timeToWait: number;
          searchChange: string;
        }) => {
          timeToWait: number;
          searchChange: string;
        };
        setFilterChange: (args: { filter: string }) => {
          filter: string;
        };
      }>();
    });
  });

  it('should infer correctly the AsyncProcess bind to a source type, and not exposed the method bind to a source', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const searchSource = signalSource<{ searchChangeText: string }>(
        'searchSource',
      );
      const { AsyncProcessOutput } = craftService(
        { name: 'AsyncProcessOutput', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            asyncProcess('searchChange', {
              method: afterRecomputation(searchSource, (searchChange) => {
                return searchChange;
              }),
              loader: async ({ params: { searchChangeText } }) => {
                expectTypeOf(searchChangeText).toEqualTypeOf<string>();
                await new Promise((resolve) => setTimeout(resolve, 1000));
                return { searchChangeText };
              },
            }),
          );
          const filterChange = craftUse(
            asyncProcess(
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
            searchChange: removeMethod(searchChange),
            filterChange: removeMethod(filterChange),
          });
          yield* craftExpose('methods', {
            setFilterChange: (args: { filter: string }) => {
              filterChange.method(args);
              return args;
            },
          });
        },
      );

      const asyncProcessOutput = craftUse(AsyncProcessOutput());
      expect(craftUse(asyncProcessOutput.props.filterChange.status())).toBe(
        'idle',
      );

      type props = (typeof asyncProcessOutput)['props'];
      expectTypeOf<props>().toMatchTypeOf<
        YieldableReactiveProperties<{
          searchChange: {
            readonly value: Signal<
              | {
                  searchChangeText: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            source: ReadonlySource<{
              searchChangeText: string;
            }>;
            hasException: Signal<boolean>;
            exception: Signal<undefined>;
            exceptions: Signal<{
              list: never[];
              params?: never;
              loader?: never;
            }>;
          };
          filterChange: {
            readonly value: Signal<
              | {
                  filter: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            additionalInsertion: 'injectedValue';
            hasException: Signal<boolean>;
            exception: Signal<undefined>;
            exceptions: Signal<{
              list: never[];
              params?: never;
              loader?: never;
            }>;
          };
        }>
      >();

      type methods = (typeof asyncProcessOutput)['methods'];
      //   ^?
      expectTypeOf<methods>().toEqualTypeOf<{
        setFilterChange: (args: { filter: string }) => {
          filter: string;
        };
      }>();
    });
  });

  it('should infer correctly the AsyncProcess bind to a method', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const _AsyncProcessOutput = craftUse(
        asyncProcess('_AsyncProcessOutput', {
          method: (searchChange: string) => {
            return searchChange;
          },
          loader: async ({ params: searchChange }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { searchChange };
          },
        }),
      );
      expectTypeOf<typeof _AsyncProcessOutput>().toMatchTypeOf<
        YieldableReactiveProperties<{
          readonly value: Signal<
            | {
                searchChange: string;
              }
            | undefined
          >;
          readonly status: Signal<CraftResourceStatus>;
          readonly isLoading: Signal<boolean>;
          hasValue: () => boolean;
          method: (args: string) => Generator<never, string, unknown>;
          hasException: Signal<boolean>;
          exception: Signal<undefined>;
          exceptions: Signal<{
            list: never[];
            params?: never;
            loader?: never;
          }>;
        }>
      >();
    });
  });

  it('should infer correctly the AsyncProcess bind to a source', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const searchSource = signalSource<{ searchChange: string }>(
        'searchSource',
      );

      const _AsyncProcessOutput = craftUse(
        asyncProcess('_AsyncProcessOutput', {
          method: afterRecomputation(searchSource, (searchChange) => {
            return searchChange;
          }),
          loader: async ({ params: searchChange }) => {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return { searchChangeResult: searchChange.searchChange };
          },
        }),
      );
      expectTypeOf<typeof _AsyncProcessOutput>().toMatchTypeOf<
        YieldableReactiveProperties<{
          readonly value: Signal<
            | {
                searchChangeResult: string;
              }
            | undefined
          >;
          readonly status: Signal<CraftResourceStatus>;
          readonly isLoading: Signal<boolean>;
          hasValue: () => boolean;
          source: ReadonlySource<{
            searchChange: string;
          }>;
          hasException: Signal<boolean>;
          exception: Signal<undefined>;
          exceptions: Signal<{
            list: never[];
            params?: never;
            loader?: never;
          }>;
        }>
      >();
    });
  });
});

describe('AsyncProcess types with identifier', () => {
  it('selectOrCreate returns an idle resource without changing select', () => {
    CraftTestBed.runInInjectionContext(() => {
      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
          method: (id: string) => id,
          identifier: (id) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      expect(asyncProcessRef.select('missing')).toBeUndefined();

      const selected = asyncProcessRef.selectOrCreate('missing');
      expect(selected).toBeDefined();
      expect(craftUse(selected.status())).toBe('idle');
      expect(asyncProcessRef.select('missing')).toBeDefined();
    });
  });

  it('should infer correctly the types of AsyncProcess', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const { AsyncProcessOutput } = craftService(
        { name: 'AsyncProcessOutput', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            asyncProcess('searchChange', {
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
                expectTypeOf(timeToWait).toEqualTypeOf<number>();
                expectTypeOf(searchChange).toEqualTypeOf<string>();
                await new Promise((resolve) => setTimeout(resolve, timeToWait));
                return { searchChange };
              },
            }),
          );
          const filterChange = craftUse(
            asyncProcess(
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
            searchChange: removeMethod(searchChange),
            filterChange: removeMethod(filterChange),
          });
          yield* craftExpose('methods', {
            setSearchChange: (args: {
              timeToWait: number;
              searchChange: string;
            }) => {
              searchChange.method(args);
              return args;
            },
            setFilterChange: (args: { filter: string }) => {
              filterChange.method(args);
              return args;
            },
          });
        },
      );

      const asyncProcessOutput = craftUse(AsyncProcessOutput());
      expect(
        craftUse(asyncProcessOutput.props.searchChange.hasException()),
      ).toBe(false);

      type props = (typeof asyncProcessOutput)['props'];
      type s = props['searchChange'];

      const search = {} as ReturnType<s['select']>;
      expectTypeOf(search).toMatchTypeOf<
        | ({
            readonly value: Signal<
              | {
                  searchChange: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue(): boolean;
          } & EmptyAsyncProcessExceptions)
        | undefined
      >();

      type f = props['filterChange'];
      //.  ^?

      const filter = {} as f;
      expectTypeOf(filter).toMatchTypeOf<
        YieldableReactiveProperties<{
          readonly value: Signal<
            | {
                filter: string;
              }
            | undefined
          >;
          readonly status: Signal<CraftResourceStatus>;
          readonly isLoading: Signal<boolean>;
          hasValue: () => boolean;
          additionalInsertion: 'injectedValue';
          hasException: Signal<boolean>;
          exception: Signal<undefined>;
          exceptions: Signal<{
            list: never[];
            params?: never;
            loader?: never;
          }>;
        }>
      >();

      type methods = (typeof asyncProcessOutput)['methods'];
      expectTypeOf<methods>().toEqualTypeOf<{
        setSearchChange: (args: {
          timeToWait: number;
          searchChange: string;
        }) => {
          timeToWait: number;
          searchChange: string;
        };
        setFilterChange: (args: { filter: string }) => {
          filter: string;
        };
      }>();
    });
  });

  it('should infer correctly the AsyncProcess bind to a source type, and not exposed the method bind to a source', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const searchSource = signalSource<{ searchChangeText: string }>(
        'searchSource',
      );
      const { AsyncProcessOutput } = craftService(
        { name: 'AsyncProcessOutput', providedIn: 'function' },
        function* () {
          const searchChange = craftUse(
            asyncProcess('searchChange', {
              method: afterRecomputation(searchSource, (searchChange) => {
                return searchChange;
              }),
              identifier: (params) => params.searchChangeText,
              loader: async ({ params: { searchChangeText } }) => {
                expectTypeOf(searchChangeText).toEqualTypeOf<string>();
                await new Promise((resolve) => setTimeout(resolve, 1000));
                return { searchChangeText };
              },
            }),
          );
          const filterChange = craftUse(
            asyncProcess(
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
            searchChange: removeMethod(searchChange),
            filterChange: removeMethod(filterChange),
          });
          yield* craftExpose('methods', {
            setFilterChange: (args: { filter: string }) => {
              filterChange.method(args);
              return args;
            },
          });
        },
      );

      const asyncProcessOutput = craftUse(AsyncProcessOutput());
      expect(craftUse(asyncProcessOutput.props.filterChange.status())).toBe(
        'idle',
      );

      try {
        const search = asyncProcessOutput.props.searchChange.select('test');
        expectTypeOf(search).toMatchTypeOf<
          | ({
              readonly value: Signal<
                | {
                    searchChangeText: string;
                  }
                | undefined
              >;
              readonly status: Signal<CraftResourceStatus>;
              readonly isLoading: Signal<boolean>;
              hasValue(): boolean;
            } & EmptyAsyncProcessExceptions)
          | undefined
        >();

        const filter = asyncProcessOutput.props.filterChange;
        expectTypeOf(filter).toMatchTypeOf<
          YieldableReactiveProperties<{
            readonly value: Signal<
              | {
                  filter: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue: () => boolean;
            additionalInsertion: 'injectedValue';
            hasException: Signal<boolean>;
            exception: Signal<undefined>;
            exceptions: Signal<{
              list: never[];
              params?: never;
              loader?: never;
            }>;
          }>
        >();

        type methods = (typeof asyncProcessOutput)['methods'];
        //   ^?
        expectTypeOf<methods>().toEqualTypeOf<{
          setFilterChange: (args: { filter: string }) => {
            filter: string;
          };
        }>();
      } catch (error) {
        console.error(error);
      }
    });
  });

  it('should infer correctly the AsyncProcess bind to a method', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const _AsyncProcessOutput = craftUse(
        asyncProcess('_AsyncProcessOutput', {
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
      const _entity = _AsyncProcessOutput.select('test');
      expectTypeOf<typeof _entity>().toMatchTypeOf<
        | ({
            readonly value: Signal<
              | {
                  searchChange: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue(): boolean;
          } & EmptyAsyncProcessExceptions)
        | undefined
      >();
    });
  });

  it('should infer correctly the AsyncProcess bind to a source', async () => {
    CraftTestBed.runInInjectionContext(() => {
      const searchSource = signalSource<{ searchChange: string }>(
        'searchSource',
      );

      const _AsyncProcessOutput = craftUse(
        asyncProcess('_AsyncProcessOutput', {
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

      const selected = _AsyncProcessOutput.select('test');
      expectTypeOf(
        selected ? craftUse(selected.value()) : undefined,
      ).toEqualTypeOf<{ searchChangeResult: string } | undefined>();
    });
  });
});

describe('asyncProcess exceptions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('typing: exposes exceptions in insertions context', () => {
    CraftTestBed.runInInjectionContext(() => {
      const shouldFail = signal(true);

      craftUse(
        asyncProcess(
          'process',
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
                      expectTypeOf(_exceptions3)
                        .toHaveProperty('list')
                        .toBeArray();
              const _exceptions2 = yield* exceptions();
                      expectTypeOf(_exceptions2).toHaveProperty('params');
              const _exceptions = yield* exceptions();
                      expectTypeOf(_exceptions).toHaveProperty('loader');
                    },
        ),
      );
    });
  });

  it('typing: captures exception returned by method and loader', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const shouldFail = signal(true);
      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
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
              : { id: params };
          },
        }),
      );

      asyncProcessRef.method('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(asyncProcessRef.exceptions()).list).toEqualTypeOf<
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

  it('typing with identifier: captures exception returned by method and loader', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const shouldFailMethod = signal(true);
      const shouldFailLoader = signal(true);

      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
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
                  { _tag: 'API_ERROR' },
                  { reason: 'missing user' as const },
                )
              : { id: params };
          },
        }),
      );

      asyncProcessRef.method('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(asyncProcessRef.exceptions()).list).toEqualTypeOf<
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

      expectTypeOf(craftUse(asyncProcessRef.exceptions()).params).toEqualTypeOf<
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

      expectTypeOf(craftUse(asyncProcessRef.exceptions()).loader).toEqualTypeOf<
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

  it('typing with identifier: return select exceptions for an identifier', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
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

      asyncProcessRef.method('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(asyncProcessRef.exceptions()).loader).toEqualTypeOf<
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
        asyncProcessRef.select('')
          ? craftUse(asyncProcessRef.select('')!.exceptions()).loader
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

  it('typing with identifier: supports union of loader exceptions', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const failed = signal(true);
      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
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

      asyncProcessRef.method('user-1');
      await vi.runAllTimersAsync();

      expectTypeOf(craftUse(asyncProcessRef.exceptions()).loader).toEqualTypeOf<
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
        asyncProcessRef.select('')
          ? craftUse(asyncProcessRef.select('')!.exceptions()).loader?._tag
          : undefined,
      ).toEqualTypeOf<'API_ERROR' | 'HTTP_ERROR' | undefined>();
    });
  });

  it('captures exception returned by method and does not trigger loader', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const loader = vi.fn(async ({ params }: { params: string }) => ({
        id: params,
      }));

      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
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

      asyncProcessRef.method('ab');
      await vi.runAllTimersAsync();

      expect(loader).not.toHaveBeenCalled();
      expect(craftUse(asyncProcessRef.hasException())).toBe(true);
      expect(
        craftUse(asyncProcessRef.exceptions()).params?.SEARCH_TERM_TOO_SHORT,
      ).toEqual({
        min: 3,
        received: 2,
      });
    });
  });

  it('captures exception returned by loader without exposing a value', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
          method: (value: string) => value,
          loader: async () =>
            craftException(
              { _tag: 'INVALID_USER_ID', scope: 'loader' },
              { from: 'loader' as const },
            ),
        }),
      );

      asyncProcessRef.method('user-1');
      await vi.runAllTimersAsync();

      expect(
        craftUse(asyncProcessRef.exceptions()).loader?.INVALID_USER_ID,
      ).toEqual({
        from: 'loader',
      });
      expect(craftUse(asyncProcessRef.value())).toBeUndefined();
      expect(craftUse(asyncProcessRef.hasException())).toBe(true);
    });
  });

  it('keeps method exceptions global in parallel asyncProcess', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const asyncProcessRef = craftUse(
        asyncProcess('asyncProcessRef', {
          method: (id: 'A' | 'B') =>
            craftException({ _tag: 'INVALID_ID' }, { params: id }),
          identifier: (id) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      asyncProcessRef.method('A');
      await vi.runAllTimersAsync();

      expect(craftUse(asyncProcessRef.exceptions()).params?.payload).toEqual({
        params: 'A',
      });
      expect(craftUse(asyncProcessRef.exceptions()).loader).toEqual({});
    });
  });
});

describe('AsyncProcess with params config', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('should accept params config and auto-trigger loader', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const myAsyncProcess = craftUse(
        asyncProcess('myAsyncProcess', {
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

      await vi.runAllTimersAsync();
      expect(craftUse(myAsyncProcess.status())).toBe('resolved');
      expect(craftUse(myAsyncProcess.value())).toEqual({
        id: '5',
        name: 'John Doe',
        email: 'test@a.com',
      });
    });
  });

  it('should accept params config with identifier', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const myAsyncProcess = craftUse(
        asyncProcess('myAsyncProcess', {
          params: () => '5',
          identifier: (params) => params,
          loader: async ({ params }) => {
            return {
              id: params,
              name: 'John Doe',
              email: 'test@a.com',
            };
          },
        }),
      );

      await vi.runAllTimersAsync();
      const entity = myAsyncProcess.select('5');
      expect(entity).toBeDefined();
      expect(craftUse(entity?.value())).toEqual({
        id: '5',
        name: 'John Doe',
        email: 'test@a.com',
      });
    });
  });

  it('gives its insertions the cancelLoading and reload the context type promises', async () => {
    await CraftTestBed.runInInjectionContext(async () => {
      const file = signal<string | undefined>(undefined);
      let reads = 0;
      const preview = craftUse(
        asyncProcess(
          'preview',
          {
            params: file,
            loader: async ({ params }) => {
              reads += 1;
              await new Promise((resolve) => setTimeout(resolve, 1000));
              return { text: `${params}#${reads}` };
            },
          },
          function* ({ cancelLoading, reload }) {
            yield* craftMethod('cancel', () => cancelLoading());
            yield* craftMethod('again', () => reload());
          },
        ),
      );

      // Cancelling a first load restores the idle state from before it.
      file.set('a.txt');
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(preview.status())).toBe('loading');
      expect(craftUse(preview.cancel())).toBe(true);
      expect(craftUse(preview.status())).toBe('idle');
      await vi.runAllTimersAsync();
      expect(craftUse(preview.value())).toBeUndefined();

      // reload() restarts the cancelled load for the same params.
      expect(craftUse(preview.again())).toBe(true);
      await vi.runAllTimersAsync();
      expect(craftUse(preview.status())).toBe('resolved');
      expect(craftUse(preview.value())).toEqual({ text: 'a.txt#2' });

      // Cancelling a later load keeps the previous result.
      file.set('b.txt');
      await vi.advanceTimersByTimeAsync(0);
      expect(craftUse(preview.cancel())).toBe(true);
      await vi.runAllTimersAsync();
      expect(craftUse(preview.status())).toBe('resolved');
      expect(craftUse(preview.value())).toEqual({ text: 'a.txt#2' });
    });
  });
});

describe('AsyncProcess types with params config', () => {
  it('should infer correctly the types of asyncProcess with params (no identifier)', () => {
    CraftTestBed.runInInjectionContext(() => {
      const _asyncProcessOutput = craftUse(
        asyncProcess('_asyncProcessOutput', {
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

      expectTypeOf<typeof _asyncProcessOutput>().toMatchTypeOf<
        YieldableReactiveProperties<{
          readonly value: Signal<
            | {
                id: string;
                name: string;
                email: string;
              }
            | undefined
          >;
          readonly status: Signal<CraftResourceStatus>;
          readonly isLoading: Signal<boolean>;
          hasValue: () => boolean;
          readonly resourceParamsSrc: Signal<string | undefined>;
          hasException: Signal<boolean>;
          exception: Signal<undefined>;
          exceptions: Signal<{
            list: never[];
            params?: never;
            loader?: never;
          }>;
        }>
      >();
    });
  });

  it('should infer correctly the types of asyncProcess with params and identifier', () => {
    CraftTestBed.runInInjectionContext(() => {
      const _asyncProcessOutput = craftUse(
        asyncProcess('_asyncProcessOutput', {
          params: () => '5',
          identifier: (params) => params,
          loader: async ({ params }) => {
            return {
              id: params,
              name: 'John Doe',
              email: 'test@a.com',
            };
          },
        }),
      );

      const entity = _asyncProcessOutput.select('5');
      expectTypeOf(entity).toMatchTypeOf<
        | ({
            readonly value: Signal<
              | {
                  id: string;
                  name: string;
                  email: string;
                }
              | undefined
            >;
            readonly status: Signal<CraftResourceStatus>;
            readonly isLoading: Signal<boolean>;
            hasValue(): boolean;
          } & EmptyAsyncProcessExceptions)
        | undefined
      >();
    });
  });
});

describe('asyncProcess — providers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exposes the asyncProcess runtime context to insertion method wrappers', () => {
    let runtimeContext: AsyncProcessMethodRuntimeContext | undefined;
    let observedRuntimeContext: AsyncProcessMethodRuntimeContext | undefined;
    const runtimeContextWrapper = provideFnWrapper(
      'Warning: dependency injection here is not type-safe and may fail at runtime',
      function* (factory, thisArg, args) {
        runtimeContext =
          injectAsyncProcessMethodRuntimeContext() ?? runtimeContext;
        return yield* factory.apply(thisArg, args);
      },
    );

    CraftTestBed.runInInjectionContext(() => {
      const processRef = craftUse(
        asyncProcess(
          'processRef',
          {
            providers: [
              runtimeContextWrapper,
              provideFnWrapObserver(() => {
                observedRuntimeContext =
                  injectAsyncProcessMethodRuntimeContext() ??
                  observedRuntimeContext;
              }),
            ],
            method: (id: string) => id,
            loader: async () => ({ count: 0 }),
          },
          function* ({ set }) {
            yield* craftMethod('initialize', () => set({ count: 1 }));
          },
        ),
      );

      expect(observedRuntimeContext?.kind).toBe('asyncProcess');
      processRef.initialize();

      expect(runtimeContext?.kind).toBe('asyncProcess');
      expect(runtimeContext?.get()).toEqual({ count: 1 });
      expect(runtimeContext?.originalSource).toContain('count: 1');
      runtimeContext?.update(() => ({ count: 10 }));
      expect(runtimeContext?.get()).toEqual({ count: 10 });
    });
  });

  it('exposes the asyncProcess resource context to runtime observers', () => {
    let resourceContext: PrimitiveResourceRuntimeContext | undefined;

    CraftTestBed.runInInjectionContext(() => {
      const processRef = craftUse(
        asyncProcess('processRef', {
          providers: [
            providePrimitiveResourceRuntimeObserver((context) => {
              resourceContext = context;
            }),
          ],
          method: (id: string) => id,
          loader: async () => ({ count: 0 }),
        }),
      );

      expect(resourceContext?.kind).toBe('asyncProcess');
      expect(resourceContext?.grouped).toBe(false);
      resourceContext?.set({ count: 1 });
      resourceContext?.update(() => ({ count: 2 }));
      expect(resourceContext?.get()).toEqual({ count: 2 });
      expect(craftUse(processRef.value())).toEqual({ count: 2 });
    });
  });

  it('providers are applied to asyncProcess method generator', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('method');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    await CraftTestBed.runInInjectionContext(async () => {
      const processRef = craftUse(
        asyncProcess('processRef', {
          providers: [
            provideFnWrapper(
              'Warning: dependency injection here is not type-safe and may fail at runtime',
              trackingWrapper,
            ),
          ],
          method: function* (id: string) {
            return id;
          },
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      expect(callLog).toEqual([]);
      processRef.method('user-1');
      await vi.runAllTimersAsync();
      expect(callLog).toContain('method');
    });
  });

  it('providers scoped to one asyncProcess do not affect a sibling', async () => {
    const callLog: string[] = [];
    const trackingWrapper: FnWrapper = function* (factory, thisArg, args) {
      callLog.push('called');
      return yield* (
        factory as (...a: unknown[]) => Generator<unknown, unknown, unknown>
      ).apply(thisArg as object, args);
    };

    await CraftTestBed.runInInjectionContext(async () => {
      const withProvider = craftUse(
        asyncProcess('withProvider', {
          providers: [
            provideFnWrapper(
              'Warning: dependency injection here is not type-safe and may fail at runtime',
              trackingWrapper,
            ),
          ],
          method: function* (id: string) {
            return id;
          },
          loader: async ({ params }) => ({ id: params }),
        }),
      );
      const withoutProvider = craftUse(
        asyncProcess('withoutProvider', {
          method: function* (id: string) {
            return id;
          },
          loader: async ({ params }) => ({ id: params }),
        }),
      );

      withoutProvider.method('x');
      await vi.runAllTimersAsync();
      expect(callLog).toEqual([]);

      withProvider.method('x');
      await vi.runAllTimersAsync();
      expect(callLog).toContain('called');
    });
  });

  it('typing: asyncProcess accepts BrandedServiceProvider in providers without type errors', () => {
    const { AsyncService, provideAsyncService } = craftService(
      { name: 'AsyncService', providedIn: 'toProvide' },
      function* () {
        yield* craftExpose('getValue', () => 42);
      },
    );

    CraftTestBed.runInInjectionContext(() => {
      const withoutProviders = craftUse(
        asyncProcess('withoutProviders', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            yield* AsyncService();
            return Promise.resolve({ id: params });
          },
        }),
      );
      type WithoutDeps = ExtractDeps<typeof withoutProviders>;
      expectTypeOf<
        'AsyncService' extends keyof WithoutDeps ? true : false
      >().toEqualTypeOf<true>();

      const withProviders = craftUse(
        asyncProcess('withProviders', {
          providers: [provideAsyncService()],
          method: (id: string) => id,
          loader: async ({ params }) => ({ id: params }),
        }),
      );
      expectTypeOf(withProviders.method).toBeFunction();
    });
  });
});
