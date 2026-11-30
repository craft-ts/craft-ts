import { computed, type Signal } from './host/craft-compat';
import {
  CraftGenShortCircuit,
  type CraftGenExceptionMarker,
} from './craft-gen';
import type { AnyCraftException } from './craft-exception';
import type { CraftResourceStatus } from './util/craft-resource-status';
import type {
  ReactiveReadRequest,
  YieldableReactiveValue,
} from './reactive-read';
import { createYieldableReactiveValue } from './reactive-read';

const CRAFT_NOT_SETTLED = Symbol('craft-not-settled');

/**
 * Thrown by a {@link CraftSettledSignal} read while its source has not settled
 * yet (`status` still `'idle'` or `'loading'`).
 *
 * It is the pending twin of {@link CraftGenShortCircuit}: both are native
 * `throw`s raised during a render pass and caught by the nearest boundary — a
 * `catchNode` for the exception, a `pendingNode` for this one. The dependency
 * on the source's `status` signal is established *before* the throw, so the
 * reading computation re-runs on its own once the source settles.
 */
export class CraftNotSettled extends Error {
  readonly [CRAFT_NOT_SETTLED] = true;
  /** Name of the async source that is not settled yet (`query` name, …). */
  readonly source: string;

  constructor(source: string) {
    super(
      `Craft async source "${source}" is not settled yet. Wrap the reading template in a pendingNode(...).`,
    );
    this.name = 'CraftNotSettled';
    this.source = source;
  }
}

export function isCraftNotSettled(value: unknown): value is CraftNotSettled {
  return (
    typeof value === 'object' && value !== null && CRAFT_NOT_SETTLED in value
  );
}

declare const CRAFT_SETTLED_BRAND: unique symbol;

/**
 * Type-only brand carried by a {@link CraftSettledSignal}. It records **which**
 * async source the reader depends on and **which** exception codes that source
 * may raise, so both requirements can be enforced by the template type-checker:
 *
 * - `Source` must be covered by a `pendingNode` boundary;
 * - `Codes` must be covered by a `catchNode` boundary.
 *
 * The brand survives passing the signal by reference (`span(users.settledValue)`)
 * and travels through `craftComputed` via the marker yielded by {@link settled}.
 * It is lost inside a lambda (`() => users.settledValue().name`) — that case is
 * a lint concern, not a type one.
 */
export interface CraftSettledBrand<
  Source extends string = string,
  Exceptions = never,
> {
  // Required (never present at runtime) so that extraction is exact: an
  // unbranded signal simply does not match, instead of matching with the
  // parameters falling back to their constraint.
  readonly [CRAFT_SETTLED_BRAND]: {
    readonly source: Source;
    readonly exceptions: Exceptions;
  };
}

/**
 * A `Signal<Value>` that never returns `undefined` and never returns a value
 * while its source carries an exception — it throws instead (see
 * {@link CraftNotSettled}). Its brand makes both obligations visible to the
 * template type-checker.
 */
export type CraftSettledSignal<
  Value,
  Source extends string = string,
  Exceptions = never,
> = Signal<Value> & CraftSettledBrand<Source, Exceptions>;

/** Type-only yields carried by a direct settled reader in a generator. */
export type CraftSettledReadMarkers<Source extends string, Exceptions> =
  | CraftPendingMarker<Source>
  | CraftGenExceptionMarker<Exceptions>;

/** A settled reader that can be consumed directly with `yield* reader()`. */
export type CraftSettledYieldableValue<
  Value,
  Source extends string = string,
  Exceptions = never,
> = YieldableReactiveValue<
  Value,
  'settledState',
  CraftSettledReadMarkers<Source, Exceptions>
> &
  CraftSettledBrand<Source, Exceptions>;

/** The async source names a value depends on (`never` when it depends on none). */
export type CraftSettledSourcesOf<Value> =
  Value extends {
    readonly [CRAFT_SETTLED_BRAND]: {
      readonly source: infer Source;
    };
  }
    ? Source extends string
      ? string extends Source
        ? never
        : Source
      : never
    : never;

/** The `craftException`s a settled read may surface. */
export type CraftSettledExceptionsOf<Value> =
  Value extends {
    readonly [CRAFT_SETTLED_BRAND]: {
      readonly exceptions: infer Exceptions;
    };
  }
    ? Exceptions
    : never;

/** The exception codes a settled read may surface. */
export type CraftSettledCodesOf<Value> = Extract<
  CraftSettledExceptionsOf<Value>,
  { readonly _tag: string }
>['_tag'];

/**
 * Type-level marker surfaced by a {@link settled} call's `Yielded`, carrying the
 * name of the async source the enclosing computation now depends on.
 *
 * Like {@link CraftGenExceptionMarker} it is **never** yielded at runtime, and is
 * intentionally not a `ServiceYieldRequest` so dependency-map extraction ignores
 * it.
 */
export interface CraftPendingMarker<Source extends string> {
  readonly __craftPendingSource__: Source;
}

/** Extracts the union of async source names advertised by the markers in `Yielded`. */
export type ExtractCraftPendingSources<Yielded> = [
  Extract<Yielded, CraftPendingMarker<any>>,
] extends [never]
  ? never
  : Extract<Yielded, CraftPendingMarker<any>> extends CraftPendingMarker<
        infer Source
      >
    ? Source
    : never;

/**
 * What a settled read reports about its source to whoever is listening — today
 * a `pendingNode` boundary, which needs a handle on the source's liveness to
 * render a reload indicator.
 *
 * A suspension is announced by a `throw`, but a **reload** is not: the stale
 * value is returned and nothing is thrown. Without this channel a boundary
 * would never learn that a source it covers is refetching.
 */
export interface CraftSettledReadNotice {
  readonly source: string;
  readonly status: Signal<CraftResourceStatus | string>;
  readonly value: Signal<unknown>;
}

export type CraftSettledReadObserver = (notice: CraftSettledReadNotice) => void;

let activeSettledReadObserver: CraftSettledReadObserver | undefined;

/**
 * Runs `work` with `observer` notified of every settled read it performs. The
 * observer is registered for the synchronous extent of the call — settled reads
 * are computations, so they evaluate inside the reader's own effect.
 */
export function ɵwithSettledReadObserver<T>(
  observer: CraftSettledReadObserver | undefined,
  work: () => T,
): T {
  const previous = activeSettledReadObserver;
  activeSettledReadObserver = observer ?? previous;
  try {
    return work();
  } finally {
    activeSettledReadObserver = previous;
  }
}

/** The minimal shape {@link craftSettledValue} needs to build a settled read. */
export type SettleableResource = {
  status: Signal<CraftResourceStatus | string>;
  value: Signal<unknown>;
  error?: Signal<Error | undefined>;
  hasException: Signal<boolean>;
  exceptions: Signal<{ list: readonly AnyCraftException[] }>;
};

/**
 * Builds the `settledValue` signal of a craft primitive. Reading it:
 *
 * - throws {@link CraftGenShortCircuit} when the source carries a business
 *   exception — routed to the nearest `catchNode`;
 * - throws {@link CraftNotSettled} while the source has no value to show yet —
 *   routed to the nearest `pendingNode`;
 * - otherwise returns the resolved value, never `undefined`.
 *
 * A reload that preserves its previous value does **not** suspend: the stale
 * value is returned while the new one is in flight (stale-while-revalidate), so
 * a refetch never blanks a screen that already has data. Only a source with
 * nothing to show suspends.
 *
 * A residual technical failure (status `'exception'` with no business exception)
 * is rethrown through the internal `error` channel, mirroring
 * `craftUntilSettled`.
 */
export function craftSettledValue<Value>(
  source: string,
  resource: SettleableResource,
): CraftSettledSignal<Value> {
  return computed(() => {
    const status = resource.status();

    activeSettledReadObserver?.({
      source,
      status: resource.status,
      value: resource.value,
    });

    if (resource.hasException()) {
      throw new CraftGenShortCircuit(
        resource.exceptions().list[0] as AnyCraftException,
      );
    }

    if (status === 'exception') {
      throw resource.error?.();
    }

    const value = resource.value();

    if (value === undefined) {
      throw new CraftNotSettled(source);
    }

    return value as Value;
  }) as CraftSettledSignal<Value>;
}

type SettledReaderOf<Ref> = Ref extends {
  settledValue: YieldableReactiveValue<infer Value, any, any> &
    CraftSettledBrand<infer Source, infer Exceptions>;
}
  ? YieldableReactiveValue<Value> & CraftSettledBrand<Source, Exceptions>
  : never;

/**
 * Reads the settled value of a craft primitive from inside a generator-based
 * computation, and records the dependency in its type:
 *
 * ```ts
 * readonly activeUserName = craftComputed('activeUserName', function* () {
 *   const users = yield* settled(this.users);
 *   // `users` is `User[]` here — never undefined, never in exception
 *   return users.filter((user) => user.active).length;
 * });
 * ```
 *
 * The primitive's `settledValue` reader is executed immediately by the Craft
 * generator runtime. The additional yielded markers are type-only and make the
 * enclosing `craftComputed`:
 *
 * - depend on the source's pending state — a `pendingNode` becomes mandatory in
 *   any template rendering it;
 * - carry the source's exceptions — a `catchNode` becomes mandatory too.
 */
export function* settled<
  const Ref extends {
    readonly settledValue: YieldableReactiveValue<any, any, any> &
      CraftSettledBrand<any, any>;
  },
>(
  resource: Ref,
): Generator<
  | CraftPendingMarker<
      SettledReaderOf<Ref> extends CraftSettledBrand<infer Source, any>
        ? Source
        : never
    >
  | CraftGenExceptionMarker<CraftSettledExceptionsOf<SettledReaderOf<Ref>>>
  | ReactiveReadRequest,
  SettledReaderOf<Ref> extends YieldableReactiveValue<infer Value, any, any>
    ? Value
    : never,
  unknown
> {
  type Value =
    SettledReaderOf<Ref> extends YieldableReactiveValue<infer T, any, any> ? T : never;
  const read = resource.settledValue as () => Generator<
    ReactiveReadRequest<Value>,
    Value,
    unknown
  >;
  return yield* read();
}

/**
 * Installs the lazily-created `settledValue` read on a resource-like primitive
 * ref (`query`, `mutation`, `asyncProcess`).
 *
 * It is a getter — the computation is only built on first read — and it is
 * **enumerable**: a template context is rebuilt by copying the ref's own
 * enumerable members, so a hidden property would not survive the trip into the
 * template.
 */
const CRAFT_STATUSES: readonly CraftResourceStatus[] = [
  'idle',
  'loading',
  'reloading',
  'resolved',
  'local',
  'exception',
];

function isRunningGenerator(value: unknown): value is Generator {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Generator).next === 'function' &&
    typeof (value as Generator)[Symbol.iterator] === 'function'
  );
}

/**
 * Builds the value `source.matchStatus(handlers)` returns: a `match` node for
 * the renderer (its source reads the status, one handler per status), and an
 * iterable for `yield*` in a computed (reads the status, runs the handler,
 * drives it when it is a generator).
 */
export function ɵcreateCraftStatusMatch(
  readStatus: () => Generator<unknown, CraftResourceStatus, unknown>,
  handlers: Readonly<
    Record<string, ((status: CraftResourceStatus) => unknown) | undefined>
  >,
): object {
  const pick = (status: CraftResourceStatus): unknown =>
    (handlers[status] ?? handlers['otherwise'])!(status);
  return {
    kind: 'match' as const,
    source: function* () {
      return { value: yield* readStatus() };
    },
    key: 'value',
    handlers: Object.fromEntries(
      CRAFT_STATUSES.map((status) => [
        status,
        () => {
          const result = pick(status);
          if (isRunningGenerator(result)) {
            throw new Error(
              `matchStatus: the '${status}' handler is a generator, which only ` +
                'runs with yield* in a computed. In a template, return the ' +
                'nodes from a plain function.',
            );
          }
          return result;
        },
      ]),
    ),
    *[Symbol.iterator]() {
      const result = pick(yield* readStatus());
      return isRunningGenerator(result) ? yield* result : result;
    },
  };
}

/**
 * The craft status of a primitive, for Craft's own internals (devtools,
 * mutation reactions, guards). The public surface has no `status`: reading it
 * goes through `matchStatus`, which cannot leave `loading` out.
 */
export function ɵreadCraftStatus(ref: object): CraftResourceStatus {
  return (Reflect.get(ref, 'status') as Signal<CraftResourceStatus>)();
}

/** Marks the `matchStatus` Craft installs, so a service shortcut can tell it from a user method of the same name. */
const CRAFT_STATUS_MATCHER = Symbol('craftStatusMatcher');

/** Whether `value` is the `matchStatus` member Craft installs on a primitive. */
export function ɵisCraftStatusMatcher(
  value: unknown,
): value is (handlers: Readonly<Record<string, unknown>>) => object {
  return typeof value === 'function' && CRAFT_STATUS_MATCHER in value;
}

function attachCraftStatusMatch(name: string, ref: object): void {
  if ('matchStatus' in ref) return;
  const status = Reflect.get(ref, 'status') as Signal<CraftResourceStatus>;
  if (typeof status !== 'function') return;
  const readStatus = createYieldableReactiveValue(status, 'status', {
    primitive: name,
    path: `${name}.status`,
  });
  const matchStatus = (
    handlers: Readonly<Record<string, (status: CraftResourceStatus) => unknown>>,
  ) => ɵcreateCraftStatusMatch(readStatus, handlers);
  Object.defineProperty(matchStatus, CRAFT_STATUS_MATCHER, { value: true });
  Object.defineProperty(ref, 'matchStatus', {
    value: matchStatus,
    // Enumerable like `settledValue`: the primitive's output is spread into
    // the service output, and a non-enumerable member would not survive it.
    enumerable: true,
    configurable: true,
  });
}

export function attachCraftSettledValue(name: string, ref: object): void {
  attachCraftStatusMatch(name, ref);
  if ('settledValue' in ref) return;

  let cached: CraftSettledSignal<unknown> | undefined;
  Object.defineProperty(ref, 'settledValue', {
    get: () =>
      (cached ??= craftSettledValue(
        name,
        ref as unknown as SettleableResource,
      )),
    enumerable: true,
    configurable: true,
  });
}

/** Creates an insertion-facing generator reader over a settled raw signal. */
export function createYieldableSettledValue<
  Value,
  Source extends string,
  Exceptions,
>(
  source: Signal<Value>,
  identity: {
    readonly primitive?: string;
    readonly insertion?: string;
    readonly path?: string;
  },
): CraftSettledYieldableValue<Value, Source, Exceptions> {
  return createYieldableReactiveValue(
    source,
    'settledState',
    identity,
  ) as CraftSettledYieldableValue<Value, Source, Exceptions>;
}
