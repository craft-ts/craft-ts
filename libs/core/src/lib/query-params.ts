import { QUERY_DEFAULTS } from './query-params-defaults';
import { ɵCRAFT_DRAWN_WRITES, ɵcraftIsDrawing } from './craft-drawing';
import { ɵinjectCraftAppState } from './host/craft-app-state';
import {
  assertInCraftContext,
  batch,
  computed,
  DestroyRef,
  inject,
  CraftInjector,
  isSignal,
  runInCraftContext,
  Signal,
  signal,
  untracked,
  WritableSignal,
} from './host/craft-compat';
import {
  InsertionsQueryParamsFactory,
  InsertionQueryParamsFactoryContext,
  QueryParamsMethods,
} from './query.core';
import { MergeObjects } from './util/types/util.type';
import { FilterSource, IsEmptyObject } from './util/util.type';
import { Prettify } from './util/util.type';
import { isGenerator, runCraftGenerator } from './craft-generator-runtime';
import { injectFnWrapper } from './fn-wrapper';
import { assignMembers } from './util/assign-members';
import {
  AnyCraftException,
  craftException,
  isCraftException,
} from './craft-exception';
import { ɵcreateHostTaggedInjector, ɵHOST_TAG_LIST } from './craft-service';
import {
  createNamedPrimitiveGen,
  type CraftPrimitiveGen,
  type InsertionOutputs,
  type NamedCraftPrimitiveGen,
  type RefuseReservedMembers,
  type ShortcutReservedMemberName,
} from './craft-primitive-gen';
import type {
  CompleteServiceDependencyMapFromYielded,
  MergeServiceDependencyMaps,
  ServiceHelperDependencies,
  ServiceDependencyMapFromValues,
} from './craft-service';
import {
  InsertionSnapshotRegistry,
  provideInsertionSnapshotRegistry,
  ɵinjectAppSnapshotRegistryIn,
  triggerAndCollectInsertions,
} from './take-app-snapshot';
import { ɵprovidePrimitiveMethodRuntimeContext } from './primitive-method-runtime-context';
import { ɵregisterCraftReplayMethod } from './craft-method-replay-registry';
import {
  ɵcreatePrimitiveResourceRuntimeContext,
  ɵobservePrimitiveResourceRuntimeContext,
} from './primitive-resource-runtime-context';
import {
  createYieldableInsertionMethod,
  isCraftMethod,
  isNonYieldableInsertionMethod,
  yieldableInvocation,
} from './yieldable';
import {
  ɵcreateInsertionInjector,
  ɵexecuteInsertion,
} from './insertion-runtime';
import { isHiddenSourceExposure } from './util/util';
import {
  ɵinjectCraftHistory,
  ɵinjectCraftLocation,
} from './craft-router-tokens';
import {
  parseSearchParams,
  serializeSearchParams,
} from './host/craft-router-runtime';
import { craftWatch } from './host/craft-signal';
import {
  createYieldableReactiveFacade,
  createYieldableReactiveValue,
  deepYieldable,
  hasDeepYieldableInsertion,
  isYieldableReactiveValue,
  nameInsertedReactiveValue,
  type YieldableReactiveProperties,
  type YieldableReactiveValue,
} from './reactive-read';
import type { YieldableInsertionMethods } from './yieldable';
import {
  capitalizeName,
  createRouteParamService,
  type RouteParamService,
} from './route-param-service';
import type { CraftRouteYieldHelper } from './craft-routes';

const QUERY_PARAMS_DEFINITION = Symbol('query-params-definition');

/** The service name made available by craftRoutes for a listed definition. */
export type QueryParamsServiceName<Name extends string> =
  `${Capitalize<Name>}QueryParams`;

export interface QueryParamsDefinitionInternals<
  Keys extends string = string,
  Output = unknown,
  Yielded = never,
> {
  readonly name: string;
  readonly queryParamsHandling?: string;
  readonly state: Record<string, AnyQueryParamsConfig>;
  readonly keys?: Keys;
  readonly output?: Output;
  readonly yielded?: Yielded;
  readonly service: RouteParamService<string, unknown>;
  readonly create: () => Generator<unknown, unknown, unknown>;
}

/** A queryParams generator that can also be listed on a craft route. */
export type QueryParamsDefinition<
  ServiceName extends string = string,
  Keys extends string = string,
  Output = unknown,
  Yielded = never,
> = CraftRouteYieldHelper<ServiceName, Output> & {
  readonly [QUERY_PARAMS_DEFINITION]: QueryParamsDefinitionInternals<
    Keys,
    Output,
    Yielded
  >;
};

export type AnyQueryParamsDefinition = QueryParamsDefinition<
  string,
  string,
  unknown,
  unknown
>;

type QueryParamsDefinitionOf<Name extends string, Ref, Keys extends string> =
  Ref extends Generator<infer Yielded, infer Output, unknown>
    ? QueryParamsDefinition<QueryParamsServiceName<Name>, Keys, Output, Yielded>
    : never;

function historyMode(options?: QueryParamsNavigationOptions) {
  return (
    options?.history ??
    (options?.replaceUrl === undefined
      ? undefined
      : options.replaceUrl
        ? 'replace'
        : 'push')
  );
}

export function queryParamsDebounce(timeMs: number) {
  return { method: 'debounce' as const, timeMs };
}
export function queryParamsThrottle(timeMs: number) {
  return { method: 'throttle' as const, timeMs };
}

export interface QueryParamsNavigationOptions {
  /** Delay until idle or write immediately and at most once per interval thereafter. */
  limitUrlUpdates?: ReturnType<
    typeof queryParamsDebounce | typeof queryParamsThrottle
  >;
  /**
   * How the write treats the other params of the URL. Defaults to `'merge'`:
   * a `queryParams` only governs its own keys. `'preserve'` keeps the whole
   * current query string untouched; `''` replaces the whole query string with
   * this `queryParams`' own keys.
   */
  queryParamsHandling?: 'merge' | 'preserve' | '';
  onSameUrlNavigation?: 'reload' | 'ignore';
  /** Defaults to replace. Takes precedence over replaceUrl at the same level. */
  history?: 'push' | 'replace';
  /** Alias for history. false pushes a new entry. */
  replaceUrl?: boolean;
  skipLocationChange?: boolean;
  preserveFragment?: boolean;
}

export type QueryParamsTrackedDependencies<
  QueryParamsType,
  InsertionsYielded = never,
  Insertions = never,
> = MergeServiceDependencyMaps<
  // Complete: listeners (`yield* on$(Service, cb)`) carry their dependencies
  // on a tracked-deps request.
  CompleteServiceDependencyMapFromYielded<InsertionsYielded>,
  ServiceDependencyMapFromValues<Insertions>
>;

export type AnyQueryParamsConfig = {
  codec: QueryParamsCodec<any, any>;
  fallbackValue: any;
};

export type QueryParamsToState<QueryParamsConfigs> = {
  [K in keyof QueryParamsConfigs]: QueryParamsConfigs[K] extends {
    codec: { decode: (input: any) => infer Decoded };
  }
    ? Exclude<Decoded, AnyCraftException>
    : never;
};

export type QueryParamDecodeErrorPayload = {
  key: string;
  value: unknown;
  error: unknown;
};

export type QueryParamDecodeError<Key extends string = string> =
  import('./craft-exception').CraftExceptionResult<
    {
      _tag: 'QueryParamDecodeError';
      scope: 'parse';
      identifier: Key;
    },
    QueryParamDecodeErrorPayload & { key: Key }
  >;

export type QueryParamEncodeErrorPayload = {
  key: string;
  value: unknown;
  error: unknown;
};

export type QueryParamEncodeError =
  import('./craft-exception').CraftExceptionResult<
    {
      _tag: 'QueryParamEncodeError';
      scope: 'serialize';
    },
    QueryParamEncodeErrorPayload
  >;

type QueryParamsParseExceptionsByKey<QueryParamsType> =
  QueryParamsType extends Record<string, AnyQueryParamsConfig>
    ? {
        [K in keyof QueryParamsType]: QueryParamDecodeError<K & string>;
      }
    : Record<string, never>;

type QueryParamsParseExceptionUnion<QueryParamsType> =
  QueryParamsParseExceptionsByKey<QueryParamsType>[keyof QueryParamsParseExceptionsByKey<QueryParamsType>];

export type QueryParamsExceptions<QueryParamsType> = {
  list: QueryParamsParseExceptionUnion<QueryParamsType>[];
  parse: Partial<QueryParamsParseExceptionsByKey<QueryParamsType>>;
};

export type QueryParamsOutput<
  QueryParamsType,
  Insertions,
  QueryParamsState,
  Dependencies = QueryParamsTrackedDependencies<QueryParamsType>,
> = YieldableReactiveValue<QueryParamsState> &
  YieldableReactiveProperties<
    MergeObjects<
      [
        {
          [K in keyof QueryParamsState]: Signal<QueryParamsState[K]>;
        },
        IsEmptyObject<Insertions> extends true
          ? {}
          : YieldableInsertionMethods<FilterSource<Insertions>>,
        {
          hasException: Signal<boolean>;
          exceptions: Signal<QueryParamsExceptions<QueryParamsType>>;
        },
        { _config: QueryParamsType } & ServiceHelperDependencies<Dependencies>,
      ]
    >
  > & {
    /**
     * Type-only brand: a value of this type was read from a `queryParams`.
     * `prefer-route-param-codec` tells it from any other reader by it, as it
     * tells a `pathParams` by `__pathParamName`.
     */
    readonly __queryParamsRef?: true;
  };

function enrichQueryParamsParseException(
  exception: AnyCraftException,
  key: string,
): AnyCraftException {
  return {
    ...exception,
    scope: 'parse',
    identifier: key,
    [exception._tag]: exception.payload,
  };
}

function createQueryParamDecodeError(
  key: string,
  value: unknown,
  error: unknown,
): AnyCraftException {
  return craftException(
    {
      _tag: 'QueryParamDecodeError',
      scope: 'parse',
      identifier: key,
    },
    { key, value, error },
  );
}

function createQueryParamEncodeError(
  key: string,
  value: unknown,
  error: unknown,
): AnyCraftException {
  return craftException(
    {
      _tag: 'QueryParamEncodeError',
      scope: 'serialize',
    },
    { key, value, error },
  );
}

const QUERY_PARAM_INVALID_YIELD_ERROR_MESSAGE =
  'queryParams generators can only yield craftService dependencies or exposed dependency helpers.';
const QUERY_PARAM_APP_START_ERROR_MESSAGE =
  'queryParams generators do not support onAppStart(...).';

export interface QueryParamsCodecConfig<
  T = unknown,
  Encoded = unknown,
  Codec extends QueryParamsCodec<Encoded, T> = QueryParamsCodec<Encoded, T>,
> {
  codec: Codec;
  fallbackValue: NoInfer<T>;
}

export type QueryParamsCodec<Encoded, Decoded> = {
  eq?: (a: Decoded, b: Decoded) => boolean;
  decode(input: Encoded): Decoded | AnyCraftException;
  encode(value: Decoded): Encoded | AnyCraftException;
};

export type QueryParamsConfig<
  T = unknown,
  Encoded = unknown,
> = QueryParamsCodecConfig<T, Encoded>;

/**
 * Creates a reactive query parameter manager that synchronizes state with URL query parameters.
 *
 * This function manages query parameter state by:
 * - Reading initial values from the URL or using default values
 * - Decoding URL values into typed values using the provided `codec`
 * - Encoding typed values back to URL values using the provided `codec`
 * - Providing reactive signals for each query parameter
 *
 * @remarks
 * Calling `queryParams(...)` creates a lazy generator; it creates no state
 * until that generator is iterated. Inside a craft service, `yield*` it to
 * create a local state. At module level, list the same definition in a route's
 * `queryParams: [...]` and call it from the page to read the route-provided
 * state.
 *
 * @param name - The query params manager name. Used to key the returned record
 *   (`const pagination = yield* queryParams('pagination', config)`) and as the
 *   injector host tag (`queryParams:pagination`), so the primitive is precisely
 *   locatable in snapshots and logs.
 * @param config - Configuration object containing:
 *   - `state`: Record of query parameter configurations, each with `fallbackValue` and `codec`
 *   - `queryParamsHandling` (optional): How to handle the other query params of the URL: `'merge'` (default, only this `queryParams`' keys are written), `'preserve'` (leave the query string untouched) or `''` (replace the whole query string)
 *   - `onSameUrlNavigation` (optional): Behavior on same URL navigation ('reload' | 'ignore')
 *   - history defaults to replace. Use push or replaceUrl: false for a new entry.
 *   - `skipLocationChange` (optional): Whether to skip updating the browser's location
 * @param insertion1 - Optional single insertion to add custom methods, computed values or side effects to the query param manager.
 *   It is a generator function of a context with `state`, `config`, `set`, `update`, `patch` and `reset`;
 *   its API is what it yields (`yield* craftMethod('name', …)`, `yield* craftComputed('name', …)`, `yield* craftExpose('name', value)`).
 *   To attach several insertions, compose them with `insertQueryParamsPipe`:
 *   `queryParams('name', config, insertQueryParamsPipe(insertion1, insertion2))` —
 *   each member then also sees the previous members' outputs on `context.insertions`.
 *   Listeners registered with `on$` (effectRef-like) are not exposed in the output.
 * @returns A single-use primitive generator resolving to a signal returning
 *   the current query parameter state,
 *   extended with:
 *   - Individual signals for each query parameter (e.g., `pagination.page()`)
 *   - Custom methods from insertions (excluding methods bound to sources)
 *   - `_config`: The original configuration
 *
 *   Consume it with `yield*` inside a generator host (craftService factory,
 *   craftGen, …). A module-level definition listed on a route can also be
 *   called and yielded to read that route's provided state.
 *
 * @example
 * Basic usage
 * ```ts
 * const myQueryParams = yield* queryParams(
 *   'myQueryParams',
 *   {
 *     state: {
 *       page: {
 *         fallbackValue: 1,
 *         codec: {
 *           decode: (value) => parseInt(value, 10),
 *           encode: (value) => String(value),
 *         },
 *       },
 *       pageSize: {
 *         fallbackValue: 10,
 *         codec: {
 *           decode: (value) => parseInt(value, 10),
 *           encode: (value) => String(value),
 *         },
 *       },
 *     },
 *   },
 *   function* ({ set, update, patch, reset }) {
 *     yield* craftExpose('set', set);
 *     yield* craftExpose('update', update);
 *     yield* craftExpose('patch', patch);
 *     yield* craftExpose('reset', reset);
 *   },
 * );
 *
 * // Access state
 * console.log(yield* myQueryParams()); // { page: 1, pageSize: 10 }
 * console.log(yield* myQueryParams.page()); // 1
 *
 * // Update state (also updates URL)
 * yield* myQueryParams.set({ page: 2, pageSize: 20 });
 * yield* myQueryParams.update(current => ({ ...current, page: current.page + 1 }));
 * yield* myQueryParams.patch({ pageSize: 50 });
 * yield* myQueryParams.reset();
 * ```
 *
 * @example
 * With custom methods via insertions
 * ```ts
 * const myQueryParams = yield* queryParams(
 *   'myQueryParams',
 *   {
 *     state: {
 *       page: {
 *         fallbackValue: 1,
 *         codec: { decode: parseInt, encode: String },
 *       },
 *     },
 *   },
 *   function* ({ state, patch }) {
 *     yield* craftMethod('goTo', function* (newPage: number) {
 *       const current = yield* state();
 *       return yield* patch({ ...current, page: newPage });
 *     });
 *   },
 * );
 *
 * yield* myQueryParams.goTo(5); // Custom method from insertion
 * ```
 *
 * @example
 * Parse exceptions with `craftException`
 * ```ts
 * import { craftException, queryParams } from '@craft-ts/core';
 *
 * const mode = yield* queryParams('mode', {
 *   state: {
 *     mode: {
 *       fallbackValue: 'success' as const,
 *       codec: {
 *         decode: (value: string) => {
 *           if (value !== 'success') {
 *             throw new Error(`Invalid mode: ${value}`);
 *           }
 *           return 'success' as const;
 *         },
 *         encode: (value) => String(value),
 *       },
 *     },
 *   },
 * });
 *
 * console.log(yield* mode.mode()); // fallbackValue when parse exception occurs
 * console.log(yield* mode.hasException()); // true/false
 * console.log((yield* mode.exceptions()).parse.mode?.INVALID_MODE_FROM_URL);
 * ```
 *
 * @example
 * ```ts
 * const filters = queryParams('filters', { state: {
 *   page: { codec: queryParamCodec.index(), fallbackValue: 0 },
 *   tag: { codec: queryParamCodec.nativeArrayOf(queryParamCodec.string()), fallbackValue: [] },
 * }});
 * ```
 */
export function queryParams<
  Name extends string,
  QueryParamsType extends Record<string, AnyQueryParamsConfig>,
  QueryParamsState = Prettify<QueryParamsToState<QueryParamsType>>,
>(
  name: Name,
  config: { state: QueryParamsType } & QueryParamsNavigationOptions,
): NamedCraftPrimitiveGen<
  Name,
  QueryParamsOutput<QueryParamsType, {}, QueryParamsState>
> &
  QueryParamsDefinitionOf<
    Name,
    NamedCraftPrimitiveGen<
      Name,
      QueryParamsOutput<QueryParamsType, {}, QueryParamsState>
    >,
    Extract<keyof QueryParamsType, string>
  > & { readonly ɵqueryValues?: QueryParamsToState<QueryParamsType> };
export function queryParams<
  Name extends string,
  QueryParamsType extends Record<string, AnyQueryParamsConfig>,
  Insertion1Yielded = never,
  QueryParamsState = Prettify<QueryParamsToState<QueryParamsType>>,
>(
  name: Name,
  config: { state: QueryParamsType } & QueryParamsNavigationOptions,
  insertion1: InsertionsQueryParamsFactory<
    NoInfer<QueryParamsType>,
    InsertionOutputs<Insertion1Yielded>,
    {},
    Insertion1Yielded
  > &
    RefuseReservedMembers<
      Insertion1Yielded,
      ShortcutReservedMemberName | 'exceptions' | 'hasException'
    >,
): NamedCraftPrimitiveGen<
  Name,
  QueryParamsOutput<
    QueryParamsType,
    InsertionOutputs<Insertion1Yielded>,
    QueryParamsState,
    QueryParamsTrackedDependencies<
      QueryParamsType,
      Insertion1Yielded,
      InsertionOutputs<Insertion1Yielded>
    >
  >
> &
  QueryParamsDefinitionOf<
    Name,
    NamedCraftPrimitiveGen<
      Name,
      QueryParamsOutput<
        QueryParamsType,
        InsertionOutputs<Insertion1Yielded>,
        QueryParamsState,
        QueryParamsTrackedDependencies<
          QueryParamsType,
          Insertion1Yielded,
          InsertionOutputs<Insertion1Yielded>
        >
      >
    >,
    Extract<keyof QueryParamsType, string>
  > & { readonly ɵqueryValues?: QueryParamsToState<QueryParamsType> };

export function queryParams(
  name: string,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  config: any,
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
  ...insertions: any[]
  // oxlint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const serviceName = `${capitalizeName(name)}QueryParams`;
  const service = createRouteParamService<string, unknown>(serviceName);
  const local = (function* () {
    // Keep creation inside iteration: a module-level route definition has no
    // Craft context until its route provider resolves it.
    return yield* createNamedPrimitiveGen(
      name,
      untracked(() => createQueryParamsRef(name, config, ...insertions)),
    );
  })();
  const read = function* () {
    const reader = service.read();
    let step = reader.next();
    while (!step.done) {
      const request = step.value as {
        resolve?: (...args: unknown[]) => unknown;
      };
      const resolve = request?.resolve;
      const wrapped =
        typeof resolve === 'function'
          ? {
              ...request,
              resolve: (...args: unknown[]) => {
                try {
                  return resolve(...args);
                } catch (error) {
                  throw new Error(
                    `queryParams("${name}") has no route-provided state. List this definition in a route's queryParams: [...] or use yield* queryParams(...) directly.`,
                    { cause: error },
                  );
                }
              },
            }
          : step.value;
      step = reader.next(yield wrapped);
    }
    return step.value;
  };
  // One value, two roles: called, it reads the route-provided state; iterated
  // directly (`yield* queryParams(...)`), it creates a local one.
  const definition = Object.assign(read, {
    next: local.next.bind(local),
    return: local.return.bind(local),
    throw: local.throw.bind(local),
    [Symbol.iterator]: () => definition,
  });
  Object.defineProperty(definition, QUERY_PARAMS_DEFINITION, {
    value: {
      name,
      state: config.state,
      queryParamsHandling: config.queryParamsHandling,
      service,
      create: () =>
        (queryParams as (...args: unknown[]) => Generator)(
          name,
          config,
          ...insertions,
        ),
    },
  });
  return definition;
}

/**
 *
 * If it is not called in an injection context, it returns the config under _config.
 */
function createQueryParamsRef<
  QueryParamsType extends Record<string, AnyQueryParamsConfig>,
  QueryParamsState = Prettify<QueryParamsToState<QueryParamsType>>,
>(
  name: string,
  config: { state: QueryParamsType } & QueryParamsNavigationOptions,
  ...insertions: any[]
): QueryParamsOutput<QueryParamsType, {}, QueryParamsState> {
  try {
    assertInCraftContext(queryParams);
  } catch (e) {
    return {
      _config: config,
    } as any;
  }

  const insertionSnapshotRegistry = new InsertionSnapshotRegistry();
  const baseInjector = inject(CraftInjector);
  const injector = ɵcreateHostTaggedInjector(
    baseInjector,
    `queryParams:${name}`,
    [provideInsertionSnapshotRegistry(insertionSnapshotRegistry)],
  );
  const history = ɵinjectCraftHistory()!;
  const location = ɵinjectCraftLocation()!;

  const defaults = inject(QUERY_DEFAULTS, { optional: true });
  const { state: queryParamsConfig, ...options } = config;

  const decodeQueryParamsState = (
    rawParams: Record<string, string | string[]>,
  ) =>
    Object.entries(queryParamsConfig).reduce(
      (acc, [key, config]) => {
        const rawValue = rawParams[key];
        if (rawValue === undefined || rawValue === null) {
          acc[key] = config.fallbackValue;
          return acc;
        }
        try {
          const decoded = config.codec.decode(rawValue);
          acc[key] = isCraftException(decoded) ? config.fallbackValue : decoded;
          return acc;
        } catch {
          acc[key] = config.fallbackValue;
          return acc;
        }
      },
      {} as Record<string, unknown>,
    ) as QueryParamsToState<QueryParamsType>;

  // URL state is updated by the router watch; the public state is a separate
  // writable Craft signal so a local set is visible synchronously and is not
  // accidentally reset by a new object returned while parsing the URL.
  const queryParamsFromUrl = signal(parseSearchParams(location().search));
  const queryParamsState = signal(
    decodeQueryParamsState(queryParamsFromUrl()),
  ) as WritableSignal<QueryParamsToState<QueryParamsType>>;
  const locationWatch = craftWatch(() => {
    const rawParams = parseSearchParams(location().search);
    // The state and the exceptions of its parse both come from this URL: one change.
    batch(() => {
      queryParamsFromUrl.set(rawParams);
      queryParamsState.set(decodeQueryParamsState(rawParams));
    });
  });
  inject(DestroyRef).onDestroy(() => locationWatch.destroy());

  const parseExceptions = computed(() =>
    Object.entries(queryParamsConfig).reduce(
      (acc, [key, config]) => {
        const rawValue = queryParamsFromUrl()?.[key];
        if (rawValue === undefined || rawValue === null) {
          return acc;
        }

        try {
          const decoded = config.codec.decode(rawValue);
          if (isCraftException(decoded)) {
            acc[key] = enrichQueryParamsParseException(decoded, key);
          }
          return acc;
        } catch (error) {
          acc[key] = enrichQueryParamsParseException(
            createQueryParamDecodeError(key, rawValue, error),
            key,
          );
          return acc;
        }
      },
      {} as Record<string, AnyCraftException>,
    ),
  );

  const exceptions = computed(() => {
    const parse = parseExceptions();
    return {
      list: Object.values(parse),
      parse,
    };
  }) as Signal<QueryParamsExceptions<QueryParamsType>>;

  const hasException = computed(() => exceptions().list.length > 0);

  // Get initial values from the url or use the fallback values
  const getDefaultState = () =>
    Object.entries(queryParamsConfig).reduce(
      (acc, [key, config]) => {
        acc[key] = config.fallbackValue;
        return acc;
      },
      {} as Record<string, unknown>,
    ) as QueryParamsToState<QueryParamsType>;

  // Save the original set method before we override it
  const originalSet = queryParamsState.set.bind(queryParamsState);
  const drawnWrites = ɵinjectCraftAppState(ɵCRAFT_DRAWN_WRITES);

  // Navigation helper
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastWrite = -Infinity;
  let destroyed = false;
  // The ref is made again at each drawing: what is on its way is shared.
  const ownKeys = Object.keys(queryParamsConfig).join('&');
  inject(DestroyRef).onDestroy(() => {
    destroyed = true;
    clearTimeout(timer);
  });
  const serialize = (newState: QueryParamsToState<QueryParamsType>) =>
    // Only include params that differ from their fallback values (SEO optimization)
    Object.entries(queryParamsConfig).reduce(
      (acc, [key, config]) => {
        const currentValue = newState[key];
        // Skip if value equals fallback value
        if (
          !(config.codec.eq
            ? config.codec.eq(currentValue, config.fallbackValue)
            : currentValue === config.fallbackValue)
        ) {
          try {
            const encoded = config.codec.encode(currentValue);
            if (isCraftException(encoded)) {
              throw createQueryParamEncodeError(key, currentValue, encoded);
            }
            acc[key] = encoded as string | string[];
          } catch (error) {
            throw createQueryParamEncodeError(key, currentValue, error);
          }
        }
        return acc;
      },
      {} as Record<string, string | string[]>,
    );

  const navigate = (
    newState: QueryParamsToState<QueryParamsType>,
    navOptions?: QueryParamsNavigationOptions,
  ) => {
    const serializedParams = serialize(newState);
    const mergedOptions = { ...defaults, ...options, ...navOptions };
    const mode =
      historyMode(navOptions) ??
      historyMode(options) ??
      defaults?.history ??
      'replace';
    let release: (() => void) | null | undefined;
    let asked: string | undefined;
    if (ɵcraftIsDrawing()) {
      const next = serializeSearchParams(serializedParams);
      const now = serializeSearchParams(
        serialize(untracked(() => queryParamsState())),
      );
      // A page drawn again because of what it wrote would write it for ever.
      // The state goes back to the address until the write lands: one already
      // on its way is not asked again in the same way.
      if (next === now) return;
      asked = JSON.stringify([
        next,
        mergedOptions.queryParamsHandling ?? 'merge',
        !!mergedOptions.skipLocationChange,
        mode,
        mergedOptions.preserveFragment !== false,
      ]);
      if (asked === drawnWrites.coming.get(ownKeys)) return;
      const { pathname } = history.get();
      release = drawnWrites.hold?.(`${pathname}${next}`, `${pathname}${now}`);
      if (release === null) return;
    }

    // Update the local state only after all codecs have encoded successfully.
    // The navigations wait for the write of a drawing: whatever fails, they
    // must stop waiting.
    try {
      originalSet(newState);
    } catch (error) {
      release?.();
      throw error;
    }

    clearTimeout(timer);
    // This write replaces what was on its way for these keys.
    drawnWrites.coming.delete(ownKeys);
    // A pending debounce/throttle write is dropped once the owner is destroyed
    // (it would land on the next route); an unthrottled write keeps the
    // previous microtask behavior and always lands.
    const write = (timed = false) => {
      if (timed && destroyed) return;
      lastWrite = Date.now();
      const current = history.get();
      let nextParams = serializedParams;
      const handling = mergedOptions.queryParamsHandling;
      if (handling === 'preserve') {
        nextParams = parseSearchParams(current.search);
      } else if (handling !== '') {
        // Default (`merge`): the other params stay; ours are all rewritten, so
        // one back to its fallback leaves the URL instead of keeping its
        // previous value. Only `''` replaces the whole query string.
        const others = parseSearchParams(current.search);
        for (const key of Object.keys(queryParamsConfig)) delete others[key];
        nextParams = { ...others, ...nextParams };
      }
      const search = serializeSearchParams(
        defaults?.processUrlSearchParams?.(nextParams) ?? nextParams,
      );
      const url = `${current.pathname}${search}${
        mergedOptions.preserveFragment === false ? '' : current.hash
      }`;
      if (mergedOptions.skipLocationChange) {
        history.skip(url, null);
        return;
      }
      if (mode === 'replace') {
        history.replace(url);
        return;
      }
      history.push(url);
    };
    // Let go after the write: the page it draws again has taken its own hold.
    const done = release ?? undefined;
    const writeThenLetGo = () => {
      if (drawnWrites.coming.get(ownKeys) === asked) {
        drawnWrites.coming.delete(ownKeys);
      }
      try {
        write();
      } finally {
        done?.();
      }
    };
    // A navigation does not wait for a timer: what is asked for later is not
    // part of the page it shows.
    const writeLater = (delayMs: number) => {
      timer = setTimeout(() => write(true), delayMs);
      done?.();
    };
    const limit = mergedOptions.limitUrlUpdates;
    if (!limit) {
      // Only a write sure to land: a timer is dropped with its owner.
      if (asked !== undefined) drawnWrites.coming.set(ownKeys, asked);
      queueMicrotask(writeThenLetGo);
    } else if (limit.method === 'debounce') writeLater(limit.timeMs);
    else {
      const remaining = lastWrite + limit.timeMs - Date.now();
      if (remaining > 0) writeLater(remaining);
      else writeThenLetGo();
    }
  };

  // Create individual property signals
  const props = Object.entries(queryParamsConfig).reduce(
    (acc, [key, config]) => {
      acc[key] = computed(() => queryParamsState()[key]);
      return acc;
    },
    {} as Record<string, Signal<unknown>>,
  );

  // Create methods
  const methods = {
    set: (
      params: QueryParamsToState<QueryParamsType>,
      navOptions?: QueryParamsNavigationOptions,
    ) => {
      navigate(params, navOptions);
      return params;
    },
    update: (
      updateFn: (
        currentParams: QueryParamsToState<QueryParamsType>,
      ) => QueryParamsToState<QueryParamsType>,
      navOptions?: QueryParamsNavigationOptions,
    ) => {
      const newState = updateFn(queryParamsState());
      navigate(newState, navOptions);
      return newState;
    },
    patch: (
      paramsOrPatchFn:
        | Partial<QueryParamsToState<QueryParamsType>>
        | ((
            currentParams: QueryParamsToState<QueryParamsType>,
          ) => Partial<QueryParamsToState<QueryParamsType>>),
      navOptions?: QueryParamsNavigationOptions,
    ) => {
      const params =
        typeof paramsOrPatchFn === 'function'
          ? paramsOrPatchFn(queryParamsState())
          : paramsOrPatchFn;
      const newState = { ...queryParamsState(), ...params };
      navigate(newState, navOptions);
      return newState;
    },
    reset: (navOptions?: QueryParamsNavigationOptions) => {
      const defaultState = getDefaultState();
      navigate(defaultState, navOptions);
    },
  };

  const insertionMethods = {
    set: (
      params: QueryParamsToState<QueryParamsType>,
      navOptions?: QueryParamsNavigationOptions,
    ) => yieldableInvocation(methods.set(params, navOptions)),
    update: (
      updateFn: (
        currentParams: QueryParamsToState<QueryParamsType>,
      ) => QueryParamsToState<QueryParamsType>,
      navOptions?: QueryParamsNavigationOptions,
    ) => yieldableInvocation(methods.update(updateFn, navOptions)),
    patch: (
      paramsOrPatchFn:
        | Partial<QueryParamsToState<QueryParamsType>>
        | ((
            currentParams: QueryParamsToState<QueryParamsType>,
          ) => Partial<QueryParamsToState<QueryParamsType>>),
      navOptions?: QueryParamsNavigationOptions,
    ) => yieldableInvocation(methods.patch(paramsOrPatchFn, navOptions)),
    reset: (navOptions?: QueryParamsNavigationOptions) =>
      yieldableInvocation(methods.reset(navOptions)),
  } as unknown as QueryParamsMethods<QueryParamsToState<QueryParamsType>>;

  runInCraftContext(injector, () =>
    ɵobservePrimitiveResourceRuntimeContext(
      ɵcreatePrimitiveResourceRuntimeContext('queryParams', {
        state: queryParamsState.asReadonly(),
        set: (value) =>
          methods.set(value as QueryParamsToState<QueryParamsType>),
        update: (updater) =>
          methods.update(
            (current) =>
              updater(current) as QueryParamsToState<QueryParamsType>,
          ),
      }),
      name,
    ),
  );

  // Process insertions
  const readonlyQueryParamsState = queryParamsState.asReadonly();
  const publicStateReader = createYieldableReactiveValue(
    readonlyQueryParamsState,
    'state',
    { primitive: 'queryParams', path: `${name}.state` },
  );
  const publicHasException = createYieldableReactiveValue(
    hasException,
    'hasException',
    { primitive: 'queryParams', path: `${name}.hasException` },
  );
  const publicExceptions = createYieldableReactiveValue(
    exceptions,
    'exceptions',
    { primitive: 'queryParams', path: `${name}.exceptions` },
  );
  const createMethodRuntimeContextProvider = (
    fn: (...args: never[]) => unknown,
  ) =>
    ɵprovidePrimitiveMethodRuntimeContext(
      'queryParams',
      {
        state: queryParamsState.asReadonly(),
        set: (next) => methods.set(next as QueryParamsToState<QueryParamsType>),
        update: (updater) =>
          methods.update(
            (current) =>
              updater(current) as QueryParamsToState<QueryParamsType>,
          ),
        patch: (patchFn) =>
          methods.patch(
            (current) =>
              patchFn(current) as Partial<QueryParamsToState<QueryParamsType>>,
          ),
      },
      fn,
    );
  const insertionResults =
    (insertions as InsertionsQueryParamsFactory<QueryParamsType, {}>[])?.reduce(
      (acc, insert) => {
        const insertionInjector = ɵcreateInsertionInjector(
          injector,
          createMethodRuntimeContextProvider,
        );
        const newInsertions = ɵexecuteInsertion(
          insert as (context: unknown) => unknown,
          [
            {
              state: publicStateReader,
              config: queryParamsConfig,
              hasException: publicHasException,
              exceptions: publicExceptions,
              ...insertionMethods,
              insertions: acc as {},
            } as InsertionQueryParamsFactoryContext<QueryParamsType, {}>,
          ],
          insertionInjector,
          {
            owner: `queryParams("${name}")`,
            invalidYieldErrorMessage: QUERY_PARAM_INVALID_YIELD_ERROR_MESSAGE,
            multipleAppStartErrorMessage: QUERY_PARAM_APP_START_ERROR_MESSAGE,
            onAppStartNotSupportedErrorMessage:
              QUERY_PARAM_APP_START_ERROR_MESSAGE,
          },
          // Wrapped by the fn-wrappers of the injector the queryParams is
          // created in, not by those provided on the primitive itself.
          baseInjector,
        );
        const wrappedInsertions = Object.entries(newInsertions).reduce(
          (wrappedAcc, [key, value]) => {
            // A listener or a derived source reader is hidden (its type is
            // source-branded too, see FilterSource). A source$, a readonly
            // source$ or a fromEventToSource$ is exposed as the source object
            // itself, as queryParams always did and as its type says.
            if (isHiddenSourceExposure(value)) {
              return wrappedAcc;
            }
            if (
              typeof value !== 'function' ||
              isSignal(value) ||
              isNonYieldableInsertionMethod(value)
            ) {
              wrappedAcc[key] = nameInsertedReactiveValue(
                value,
                key,
                'queryParams',
                `${name}.${key}`,
              );
              return wrappedAcc;
            }
            if (isYieldableReactiveValue(value)) {
              wrappedAcc[key] = nameInsertedReactiveValue(
                value,
                key,
                'queryParams',
                `${name}.${key}`,
              );
              return wrappedAcc;
            }
            if (isCraftMethod(value)) {
              // A craftMethod yielded by the insertion already owns its
              // `method:<name>` injector and replay registration; only its
              // result becomes a yieldable invocation.
              wrappedAcc[key] = createYieldableInsertionMethod(
                value as (...args: unknown[]) => unknown,
                {
                  injector: insertionInjector,
                  invalidYieldErrorMessage:
                    QUERY_PARAM_INVALID_YIELD_ERROR_MESSAGE,
                  multipleAppStartErrorMessage:
                    QUERY_PARAM_APP_START_ERROR_MESSAGE,
                  onAppStartNotSupportedErrorMessage:
                    QUERY_PARAM_APP_START_ERROR_MESSAGE,
                },
              );
              return wrappedAcc;
            }
            const methodInjector = ɵcreateHostTaggedInjector(
              injector,
              `method:${key}`,
              [
                createMethodRuntimeContextProvider(
                  value as (...args: never[]) => unknown,
                ),
              ],
            );
            const wrappedFn = runInCraftContext(methodInjector, () =>
              injectFnWrapper()(value as (...args: unknown[]) => unknown),
            );
            const exposedMethod = createYieldableInsertionMethod(wrappedFn, {
              injector: methodInjector,
              invalidYieldErrorMessage: QUERY_PARAM_INVALID_YIELD_ERROR_MESSAGE,
              multipleAppStartErrorMessage: QUERY_PARAM_APP_START_ERROR_MESSAGE,
              onAppStartNotSupportedErrorMessage:
                QUERY_PARAM_APP_START_ERROR_MESSAGE,
            });
            ɵregisterCraftReplayMethod(methodInjector, (_receiver, args) => {
              const result = runInCraftContext(methodInjector, () =>
                exposedMethod(...args),
              );
              return isGenerator(result)
                ? runCraftGenerator({
                    iterator: result,
                    injector: methodInjector,
                    hostScope: 'function',
                    invalidYieldErrorMessage:
                      QUERY_PARAM_INVALID_YIELD_ERROR_MESSAGE,
                    multipleAppStartErrorMessage:
                      QUERY_PARAM_APP_START_ERROR_MESSAGE,
                    onAppStartNotSupportedErrorMessage:
                      QUERY_PARAM_APP_START_ERROR_MESSAGE,
                  }).value
                : result;
            });
            wrappedAcc[key] = exposedMethod;
            return wrappedAcc;
          },
          {} as Record<string, unknown>,
        );
        return {
          ...acc,
          ...wrappedInsertions,
        };
      },
      {} as Record<string, unknown>,
    ) || {};

  const queryParamsCallable = readonlyQueryParamsState;
  Object.defineProperty(queryParamsCallable, 'name', {
    configurable: true,
    writable: true,
    value: undefined,
  });
  assignMembers(queryParamsCallable, { ...props, ...insertionResults });
  const queryParamsOutput = Object.assign(queryParamsCallable, {
    hasException,
    exceptions,
    _config: config,
  }) as unknown as QueryParamsOutput<QueryParamsType, {}, QueryParamsState>;

  const snapshotRegistry = ɵinjectAppSnapshotRegistryIn(injector);
  const hostTagList: readonly string[] =
    injector.get(ɵHOST_TAG_LIST, null) ?? [];

  const destroyRefParam = injector.get(DestroyRef, null);

  if (snapshotRegistry && destroyRefParam) {
    snapshotRegistry.registerSnapshotReader(
      'queryParams',
      hostTagList,
      () => {
        const insertionSnapshots = triggerAndCollectInsertions(
          insertionSnapshotRegistry,
        );
        let stateSnapshot: unknown;
        try {
          stateSnapshot = {
            value: queryParamsState(),
            ...(insertionSnapshots ? { insertions: insertionSnapshots } : {}),
          };
        } catch (error) {
          stateSnapshot = {
            error: error instanceof Error ? error.message : String(error),
          };
        }
        return stateSnapshot;
      },
      destroyRefParam,
    );
  }

  const publicQueryParams = createYieldableReactiveFacade(queryParamsOutput, {
    name,
    primitive: 'queryParams',
    path: name,
  });
  return (
    hasDeepYieldableInsertion(insertions)
      ? deepYieldable(publicQueryParams)
      : publicQueryParams
  ) as QueryParamsOutput<QueryParamsType, {}, QueryParamsState>;
}

export function ɵisQueryParamsDefinition(
  value: unknown,
): value is AnyQueryParamsDefinition {
  return typeof value === 'function' && QUERY_PARAMS_DEFINITION in value;
}

export function ɵqueryParamsDefinitionInternals(
  definition: AnyQueryParamsDefinition,
): QueryParamsDefinitionInternals<string, unknown, unknown> {
  return definition[QUERY_PARAMS_DEFINITION];
}
