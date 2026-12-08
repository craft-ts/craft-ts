import {
  DestroyRef,
  EventEmitter,
  inject,
  CraftInjector,
  runInCraftContext,
} from './host/craft-compat';
import { isGenerator, isGeneratorFunction } from './craft-generator-runtime';
import { craftUse } from './craft-use';
import type {
  CompleteServiceDependencyMapFromYielded,
  ExtractServiceHelperDependencyMap,
  GetServiceOutput,
  SERVICE_HELPER_DEPENDENCIES,
  ServiceReference,
} from './craft-service';
import type { ExtractCraftGenExceptions } from './craft-gen';
import type { HelperDependencyMap } from './craft-primitive-gen';
import type { ReadonlySource$ } from './source$';
import { SourceBranded } from './util/util';
import { yieldableInvocation } from './yieldable';
import type { ServiceTrackedDepsRequest } from './craft-primitive-gen';
import {
  ɵactiveMachineScope,
  ɵregisterMachineSource,
} from './craft-state-machine-runtime';

type SourceSubscription<SourceType> = {
  subscribe: (callback: (value: SourceType) => void) => { unsubscribe(): void };
};

type ExternalSource<SourceType> = {
  subscribe: EventEmitter<SourceType>['subscribe'];
};

// Typed exceptions must be handled by a stream terminal before on$ consumes it.
type CraftStreamSource<SourceType, Yielded> = {
  readonly __craftResourceMethodStream: true;
  readonly __craftResourceMethodStreamTypes?: { readonly yielded: Yielded };
  subscribe(observer: {
    next(value: SourceType): void;
    error(error: unknown): void;
  }): { unsubscribe(): void };
};

type AnyCraftStreamSource = {
  readonly __craftResourceMethodStream: true;
  readonly __craftResourceMethodStreamTypes?: {
    readonly params: unknown;
    readonly yielded: unknown;
  };
  subscribe(observer: never): { unsubscribe(): void };
};

type StreamYielded<Stream> = Stream extends {
  readonly __craftResourceMethodStreamTypes?: {
    readonly yielded: infer Yielded;
  };
}
  ? Yielded
  : never;
type StreamValue<Stream> = Stream extends {
  readonly __craftResourceMethodStreamTypes?: { readonly params: infer Value };
}
  ? Value
  : never;

/**
 * A listener registered with `on$(source, callback)`. It subscribes as soon as
 * it is created; `yield*` it inside an insertion (or any generator host) to
 * fold the source's dependencies into the host. A listener is never exposed.
 */
type OnListener<Dependencies extends object> = keyof Dependencies extends never
  ? Generator<never, void, unknown>
  : Generator<ServiceTrackedDepsRequest<Dependencies>, void, unknown>;

type TrackedOnSource<Dependencies extends object> =
  keyof Dependencies extends never
    ? SourceBranded & OnListener<Dependencies>
    : SourceBranded &
        OnListener<Dependencies> & {
          readonly [SERVICE_HELPER_DEPENDENCIES]?: Dependencies;
        };

type IsUnion<Value, Whole = Value> = Value extends unknown
  ? [Whole] extends [Value]
    ? false
    : true
  : never;

/**
 * The source a "source service" exposes: a craftService exposes its named
 * primitives, so the service `on$` subscribes to is one exposing exactly one
 * source (`yield* source$<void>('reset$')`) — `never` otherwise.
 */
type ExposedSource<Output> = {
  [Key in keyof Output]: Output[Key] extends ReadonlySource$<any, any>
    ? Key
    : never;
}[keyof Output] extends infer SourceKey extends keyof Output
  ? [SourceKey] extends [never]
    ? never
    : true extends IsUnion<SourceKey>
      ? never
      : Output[SourceKey]
  : never;

type SourceHelperOutput<Helper extends ServiceReference> =
  ExposedSource<GetServiceOutput<Helper>> extends ReadonlySource$<
    infer SourceType,
    infer _Name extends string
  >
    ? SourceType
    : never;

type SourceHelper<Helper extends ServiceReference> =
  ExposedSource<GetServiceOutput<Helper>> extends ReadonlySource$<
    infer _SourceType,
    infer _Name extends string
  >
    ? Helper
    : never;

/**
 * Inside a `transitionStep(...)`, `on$` is a machine registration: the callback
 * is driven through the craft runtime with its declaring step restored, so the
 * `transit(...)` attempts it yields target that step. Consume it with `yield*`
 * so the callback's dependencies join the machine's dependency graph.
 */
export function on$<SourceType, Name extends string, Yielded>(
  source: ReadonlySource$<SourceType, Name>,
  callback: (source: SourceType) => Generator<Yielded, unknown, unknown>,
): Generator<
  | Yielded
  | ServiceTrackedDepsRequest<
      HelperDependencyMap<ReadonlySource$<SourceType, Name>>
    >,
  void,
  unknown
>;
export function on$<State, SourceType, Name extends string>(
  source: ReadonlySource$<SourceType, Name>,
  callback: (source: SourceType) => State,
): TrackedOnSource<HelperDependencyMap<ReadonlySource$<SourceType, Name>>>;
export function on$<State, SourceType>(
  source: ExternalSource<SourceType> & {
    readonly __craftResourceMethodStream?: never;
  },
  callback: (source: SourceType) => State,
): SourceBranded & OnListener<{}>;
export function on$<Stream extends AnyCraftStreamSource, CallbackYielded>(
  source: Stream &
    ([ExtractCraftGenExceptions<StreamYielded<Stream>>] extends [never]
      ? unknown
      : never),
  callback: (
    source: StreamValue<Stream>,
  ) => Generator<CallbackYielded, unknown, unknown>,
): Generator<
  | CallbackYielded
  | ServiceTrackedDepsRequest<
      CompleteServiceDependencyMapFromYielded<StreamYielded<Stream>>
    >,
  void,
  unknown
>;
export function on$<State, Stream extends AnyCraftStreamSource>(
  source: Stream &
    ([ExtractCraftGenExceptions<StreamYielded<Stream>>] extends [never]
      ? unknown
      : never),
  callback: (source: StreamValue<Stream>) => State,
): TrackedOnSource<
  CompleteServiceDependencyMapFromYielded<StreamYielded<Stream>>
>;
export function on$<State, Helper extends ServiceReference>(
  source: SourceHelper<Helper>,
  callback: (source: SourceHelperOutput<Helper>) => State,
): TrackedOnSource<ExtractServiceHelperDependencyMap<Helper>>;
export function on$<State, SourceType>(
  source:
    | SourceSubscription<SourceType>
    | CraftStreamSource<SourceType, unknown>
    | ExternalSource<SourceType>
    | ServiceReference,
  callback: (source: SourceType) => State,
  // The machine overload resolves to a registration generator instead of a
  // branded source, so the implementation signature stays deliberately loose.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  if (ɵactiveMachineScope()) {
    if (
      typeof source === 'object' &&
      source !== null &&
      '__craftResourceMethodStream' in source
    ) {
      const stream = source as CraftStreamSource<SourceType, unknown>;
      return ɵregisterMachineSource(
        {
          subscribe: (next) =>
            stream.subscribe({
              next,
              error: (error) => {
                throw error;
              },
            }),
        },
        callback as (value: never) => unknown,
      );
    }
    return ɵregisterMachineSource(
      source as never,
      callback as (value: never) => unknown,
    ) as unknown as SourceBranded;
  }

  const resolvedSource = (
    typeof source === 'function'
      ? exposedSource(craftUse((source as () => Generator)()))
      : source
  ) as SourceSubscription<SourceType>;

  if ('__craftResourceMethodStream' in resolvedSource) {
    const stream = resolvedSource as unknown as CraftStreamSource<
      SourceType,
      unknown
    >;
    if (isGeneratorFunction(callback)) {
      return (function* () {
        subscribeToStream(stream, callback);
      })();
    }
    subscribeToStream(stream, callback);
    // Plain callbacks may also return an invocation, which selects the
    // generator overload. This registration has already subscribed.
    return Object.assign(yieldableInvocation(undefined), SourceBranded);
  }

  const destroyRef = inject(DestroyRef);
  const sub = resolvedSource.subscribe((value) => {
    callback(value);
  });
  destroyRef.onDestroy(() => sub.unsubscribe());

  // Already subscribed: `yield*` only hands the listener to its host, which
  // never exposes it.
  return Object.assign(yieldableInvocation(undefined), SourceBranded);
}

function subscribeToStream<SourceType>(
  stream: CraftStreamSource<SourceType, unknown>,
  callback: (value: SourceType) => unknown,
): void {
  const injector = inject(CraftInjector);
  const destroyRef = inject(DestroyRef);
  const subscription = stream.subscribe({
    next(value) {
      runInCraftContext(injector, () => {
        const result = callback(value);
        if (isGenerator(result)) craftUse(result);
      });
    },
    error(error) {
      throw error;
    },
  });
  destroyRef.onDestroy(() => subscription.unsubscribe());
}

function isSubscribable(value: unknown): boolean {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { subscribe?: unknown }).subscribe === 'function'
  );
}

/** The single source a resolved "source service" exposes (see {@link ExposedSource}). */
function exposedSource(service: unknown): unknown {
  if (isSubscribable(service)) return service;
  const sources = Object.values(service as object).filter(isSubscribable);
  if (sources.length !== 1) {
    throw new Error(
      `on$(service, ...) needs a craftService exposing exactly one source; this one exposes ${sources.length}.`,
    );
  }
  return sources[0];
}
