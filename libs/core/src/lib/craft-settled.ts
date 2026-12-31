import { computed, signal, type Signal } from './host/craft-compat';
import { ɵbrandAsCraftSignal } from './host/craft-signal';
import { RAW_REACTIVE_VALUE } from './reactive-read';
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
 * `catchNode` for the exception, an `asyncStateNode` for this one. The dependency
 * on the source's `status` signal is established *before* the throw, so the
 * reading computation re-runs on its own once the source settles.
 */
export class CraftNotSettled extends Error {
  readonly [CRAFT_NOT_SETTLED] = true;
  /** Name of the async source that is not settled yet (`query` name, …). */
  readonly source: string;
  /**
   * Why there is no value: the source is `loading` (it started and has nothing
   * yet) or `idle` (it has not started — no params yet, never triggered).
   */
  readonly reason: 'loading' | 'idle';

  readonly settledNotice?: CraftSettledReadNotice;
  constructor(
    source: string,
    reason: 'loading' | 'idle' = 'loading',
    settledNotice?: CraftSettledReadNotice,
  ) {
    super(
      `Craft async source "${source}" is not settled yet. Answer its state with an asyncStateNode(...).`,
    );
    this.name = 'CraftNotSettled';
    this.source = source;
    this.reason = reason;
    this.settledNotice = settledNotice;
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
 * - `Source` must be answered by an `asyncStateNode`;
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
  ReloadSources extends string = string,
  IdleSources extends string = string,
  ReplacedSources extends string = string,
  DataSources extends string = Source,
> {
  // Required (never present at runtime) so that extraction is exact: an
  // unbranded signal simply does not match, instead of matching with the
  // parameters falling back to their constraint.
  readonly [CRAFT_SETTLED_BRAND]: {
    readonly source: Source;
    readonly exceptions: Exceptions;
    readonly reloading: ReloadSources;
    /** Sources whose read may suspend because they have not started (idle). */
    readonly idle: IdleSources;
    /**
     * Sources whose own data is replaced while they load: the reader keeps
     * showing something (a previous page, an initial value), so their
     * `loading` state is already answered where the data is displayed and
     * claims no `asyncStateNode`. Their exceptions are still demanded.
     */
    readonly replaced: ReplacedSources;
    /**
     * Sources whose **data** the reader depends on. A source listed in
     * `source` but not here is read as an indicator only (`isLoading`,
     * `status`): displaying that read is already a way of showing the phase.
     */
    readonly data: DataSources;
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
  ReloadSources extends string = never,
  IdleSources extends string = never,
> = Signal<Value> &
  CraftSettledBrand<Source, Exceptions, ReloadSources, IdleSources> &
  WaitedSource<Source>;

/**
 * The brand carried by a *raw* read of an async resource (`value`, `status`,
 * `isLoading`, `snapshot`): reading the phase of a source without going
 * through `settledValue` still owes its loading and reloading phases a UX
 * decision. Exceptions and idle are not raised by a raw read (it returns
 * `undefined` instead of throwing), so they stay out of the brand.
 *
 * Empty when the source name is not a literal: an unnamed resource has no
 * source to point at.
 */
export type CraftPhaseReadBrand<
  Source extends string,
  ReloadSources extends string = never,
  DataSources extends string = Source,
> = string extends Source
  ? {}
  : [Source] extends [never]
    ? {}
    : CraftSettledBrand<
        Source,
        never,
        ReloadSources,
        never,
        never,
        DataSources
      >;

/** Preserve associations before a computed merges independent sources and codes. */
export type SettledOriginsOf<Value> = Value extends {
  readonly __craftSettledOrigins__: infer Origins;
}
  ? Origins
  : never;
export type WithSettledOrigins<Origins> = [Origins] extends [never]
  ? {}
  : { readonly __craftSettledOrigins__: Origins };
/**
 * Set by a settled read only: a raw read (`value`, `status`) names the same
 * source, but gives `undefined` instead of waiting.
 */
export type WaitedSource<Source extends string> = {
  readonly __craftSettledOrigins__: { readonly waits: Source };
};
/** The sources a value waits for: it has none to give while they load. */
export type CraftWaitedSourcesOf<Value> =
  SettledOriginsOf<Value> extends infer Origins
    ? Origins extends { readonly waits: infer Source extends string }
      ? Source
      : never
    : never;
type ExceptionOrigins<Source, Exceptions> = Exceptions extends {
  readonly _tag: infer Code extends string;
}
  ? { readonly source: Source; readonly code: Code }
  : never;
/** Type-only yields carried by a direct settled reader in a generator. */
export type CraftSettledReadMarkers<
  Source extends string,
  Exceptions,
  ReloadSources extends string = never,
  IdleSources extends string = never,
  Origins = never,
  DataSources extends string = Source,
> =
  | (CraftPendingMarker<Source, ReloadSources, IdleSources, DataSources> &
      WithSettledOrigins<
        | Origins
        | ([Extract<Origins, { readonly code: string }>] extends [never]
            ? ExceptionOrigins<Source, Exceptions>
            : never)
      >)
  | CraftGenExceptionMarker<Exceptions>;

/**
 * What reading a branded value owes its consumer: the markers of the source it
 * depends on. One definition for a local read (`yield* total()`) and a read
 * through a service (`yield* View.total()`).
 */
export type CraftReadMarkersOf<V> =
  // An `any` value matches every branch below and would yield markers naming
  // any source and any code, absorbing those of the reads beside it.
  0 extends 1 & V
    ? never
    : // A guard for the checker only; a bare brand would mean `Exceptions = never`.
      V extends CraftSettledBrand<string, unknown>
      ? V extends CraftSettledBrand<
          infer Source,
          infer Exceptions,
          infer ReloadSources,
          infer IdleSources,
          string,
          infer DataSources
        >
        ? CraftSettledReadMarkers<
            Source,
            Exceptions,
            ReloadSources,
            IdleSources,
            SettledOriginsOf<V>,
            DataSources
          >
        : never
      : never;

/** A settled reader that can be consumed directly with `yield* reader()`. */
export type CraftSettledYieldableValue<
  Value,
  Source extends string = string,
  Exceptions = never,
  ReloadSources extends string = never,
  IdleSources extends string = never,
  Origins = never,
> = YieldableReactiveValue<
  Value,
  'settledState',
  | CraftSettledReadMarkers<
      Source,
      Exceptions,
      ReloadSources,
      IdleSources,
      Origins
    >
  | WaitedSource<Source>
> &
  CraftSettledBrand<Source, Exceptions, ReloadSources, IdleSources> &
  WithSettledOrigins<Origins> &
  WaitedSource<Source>;

/** Subset of pending sources that declare a background refresh trigger. */
export type CraftSettledReloadSourcesOf<Value> =
  Value extends CraftSettledBrand<string, unknown, infer Sources>
    ? string extends Sources
      ? never
      : Sources
    : never;

/** Subset of sources whose data (not only their phase) the value depends on. */
export type CraftSettledDataSourcesOf<Value> = Value extends {
  readonly [CRAFT_SETTLED_BRAND]: {
    readonly data: infer Sources;
  };
}
  ? Sources extends string
    ? string extends Sources
      ? never
      : Sources
    : never
  : never;

/** Subset of pending sources that may be idle: they have not started yet. */
export type CraftSettledIdleSourcesOf<Value> =
  Value extends CraftSettledBrand<string, unknown, string, infer Sources>
    ? string extends Sources
      ? never
      : Sources
    : never;

/** Subset of sources that keep showing replacement data while they load. */
export type CraftSettledReplacedSourcesOf<Value> = Value extends {
  readonly [CRAFT_SETTLED_BRAND]: {
    readonly replaced: infer Sources;
  };
}
  ? Sources extends string
    ? string extends Sources
      ? never
      : Sources
    : never
  : never;

/**
 * The sources a value leaves in `loading` demand: its sources, minus those that
 * keep showing replacement data while they load.
 */
export type CraftSettledLoadingSourcesOf<Value> = Exclude<
  CraftSettledSourcesOf<Value>,
  CraftSettledReplacedSourcesOf<Value>
>;

/** The async source names a value depends on (`never` when it depends on none). */
export type CraftSettledSourcesOf<Value> = Value extends {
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
export type CraftSettledExceptionsOf<Value> = Value extends {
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
export interface CraftPendingMarker<
  Source extends string,
  ReloadSources extends string = never,
  IdleSources extends string = never,
  DataSources extends string = Source,
> {
  readonly __craftPendingSource__: Source;
  readonly __craftReloadSources__: ReloadSources;
  readonly __craftIdleSources__: IdleSources;
  /** The sources whose data (not only their phase) the computation reads. */
  readonly __craftDataSources__: DataSources;
}

export type ExtractCraftReloadSources<Yielded> =
  Yielded extends CraftPendingMarker<string, infer Sources, any>
    ? string extends Sources
      ? never
      : Sources
    : never;

export type ExtractCraftDataSources<Yielded> =
  Yielded extends CraftPendingMarker<string, string, string, infer Sources>
    ? string extends Sources
      ? never
      : Sources
    : never;

export type ExtractCraftIdleSources<Yielded> =
  Yielded extends CraftPendingMarker<string, any, infer Sources>
    ? string extends Sources
      ? never
      : Sources
    : never;

/** Extracts the union of async source names advertised by the markers in `Yielded`. */
export type ExtractCraftPendingSources<Yielded> = [
  Extract<Yielded, CraftPendingMarker<any, any, any>>,
] extends [never]
  ? never
  : Extract<
        Yielded,
        CraftPendingMarker<any, any, any>
      > extends CraftPendingMarker<infer Source, any, any>
    ? Source
    : never;

/**
 * What a settled read reports about its source to whoever is listening — today
 * an `asyncStateNode` or a `pendingNode` boundary, which need a handle on the
 * source's liveness.
 *
 * A suspension is announced by a `throw`, but a **reload** is not: the stale
 * value is returned and nothing is thrown. Without this channel a boundary
 * would never learn that a source it covers is refetching.
 */
export interface CraftSettledReadNotice {
  readonly source: string;
  readonly status: Signal<CraftResourceStatus | string>;
  readonly value: Signal<unknown>;
  /** Present when the read comes from a resource: lets a listener show its exception. */
  readonly hasException?: Signal<boolean>;
  readonly exceptions?: Signal<{ readonly list: readonly AnyCraftException[] }>;
  /**
   * What kind of primitive the notice reports on, when known. A mutation or an
   * asyncProcess is the answer to something the user did; a query follows its
   * params.
   */
  readonly kind?: CraftSettledSourceKind;
}

/** The primitive a settled read comes from. */
export type CraftSettledSourceKind = 'query' | 'mutation' | 'asyncProcess';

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

/**
 * The notice a settled reader reports about its source, without evaluating
 * anything the caller would see: the read runs, its outcome (a value, a
 * suspension, an exception) is dropped, and only the notice is kept.
 */
export function ɵsettledNoticeOf(
  read: () => unknown,
): CraftSettledReadNotice | undefined {
  let found: CraftSettledReadNotice | undefined;
  try {
    ɵwithSettledReadObserver((notice) => {
      found ??= notice;
    }, read);
  } catch {
    // A suspended or failed read still reported its source first.
  }
  return found;
}

/**
 * Every notice a read reports, in the order it reported them — the runtime
 * link from a *derived* value to the async sources behind it.
 *
 * A `craftComputed` that reads resources, through `yield* settled(resource)` or
 * through a raw read (`yield* resource.value()`, `status()`, `isLoading()`),
 * replays the notices of what it read each time it is read in turn, a computed
 * of a computed included. Collecting them is how an `asyncStateNode` or an
 * `asyncPhase` handed such a computed follows the aggregated phase of its
 * sources. The outcome of the read itself is dropped.
 *
 * Only reads that actually ran are known: a source behind a branch the
 * computation did not take is not linked until it takes it.
 */
export function ɵsettledNoticesOf(
  read: () => unknown,
): readonly CraftSettledReadNotice[] {
  const found = new Set<CraftSettledReadNotice>();
  try {
    ɵwithSettledReadObserver((notice) => {
      found.add(notice);
    }, read);
  } catch {
    // A suspended or failed read still reported its sources first.
  }
  return [...found];
}

/**
 * The raw phase signals of a resource (`value`, `status`, `isLoading`) and the
 * resource they belong to. A generator reading one of them reports the
 * resource's notice, so the computed it runs in remembers where it comes from.
 */
const phaseSignalOwners = new WeakMap<
  object,
  { readonly name: string; readonly resource: SettleableResource }
>();
const noticesByResource = new WeakMap<object, CraftSettledReadNotice>();
const kindsByResource = new WeakMap<object, CraftSettledSourceKind>();
/**
 * How many holds keep the settled read of a notice suspended. Created with the
 * notice, so a read and a hold taken later always meet on the same signal.
 */
const holdsByNotice = new WeakMap<
  CraftSettledReadNotice,
  ReturnType<typeof signal<number>>
>();

/**
 * Keeps the **settled read** of the source behind `notice` suspended — as if it
 * had no value yet — until the returned release is called. The source itself
 * (`status`, `value`, `isLoading`) is untouched: only what a template reads
 * through `settledValue` is withheld.
 *
 * This is what lets an async indicator that *replaces* its content stay up for
 * a minimum time without the content showing beneath it. A business exception
 * is never withheld. Releasing twice is harmless.
 */
export function ɵholdSettledRead(notice: CraftSettledReadNotice): () => void {
  const holds = holdsByNotice.get(notice);
  if (!holds) return () => undefined;
  holds.update((count) => count + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds.update((count) => count - 1);
  };
}

/**
 * Whether the settled read behind `notice` would now answer, with a value or
 * with the failure of its source. For a reader that suspended where nothing
 * tracks it, and has to ask again.
 */
export function ɵcanReadSettled(notice: CraftSettledReadNotice): boolean {
  if (notice.hasException?.() || notice.status() === 'exception') return true;
  return (
    notice.value() !== undefined && (holdsByNotice.get(notice)?.() ?? 0) === 0
  );
}

/** One notice per resource, so every reader of a resource reports the same one. */
function noticeOfSettleable(
  source: string,
  resource: SettleableResource,
): CraftSettledReadNotice {
  let notice = noticesByResource.get(resource);
  if (!notice) {
    notice = {
      source,
      status: resource.status,
      value: resource.value,
      hasException: resource.hasException,
      exceptions: resource.exceptions,
      kind: kindsByResource.get(resource),
    };
    noticesByResource.set(resource, notice);
    holdsByNotice.set(notice, signal(0));
  }
  return notice;
}

function registerPhaseSignal(
  signal: unknown,
  owner: { readonly name: string; readonly resource: SettleableResource },
): void {
  if (typeof signal !== 'function') return;
  phaseSignalOwners.set(signal, owner);
  const raw = Reflect.get(signal, RAW_REACTIVE_VALUE) as unknown;
  if (typeof raw === 'function') phaseSignalOwners.set(raw, owner);
}

/**
 * Reports to the active observer that `read` — a signal a generator is about
 * to read — is a raw phase read of a resource. Nothing happens for any other
 * signal, or when nobody observes.
 */
export function ɵnoticeRawPhaseRead(read: unknown): void {
  if (!activeSettledReadObserver || typeof read !== 'function') return;
  const owner = phaseSignalOwners.get(read);
  if (owner) {
    activeSettledReadObserver(noticeOfSettleable(owner.name, owner.resource));
  }
}

/**
 * Name of the resource whose `value`, `status` or `isLoading` is `read`;
 * `undefined` for any other signal.
 */
export function ɵsourceNameOf(read: unknown): string | undefined {
  if (typeof read !== 'function') return undefined;
  const raw = Reflect.get(read, RAW_REACTIVE_VALUE) as unknown;
  return phaseSignalOwners.get(typeof raw === 'function' ? raw : read)?.name;
}

/** A cached computation may be rendered in multiple boundaries. Record its
 * dependencies once per evaluation and notify each reader, including cache
 * hits and suspended reads. Never retain a renderer or a boundary here. */
export function ɵtrackSettledReads<T>(
  evaluate: () => T,
  create: (compute: () => T) => Signal<T>,
): Signal<T> {
  let notices: Set<CraftSettledReadNotice> | undefined;
  const collect = (notice: CraftSettledReadNotice) =>
    (notices ??= new Set()).add(notice);
  const result = create(() => {
    notices?.clear();
    return ɵwithSettledReadObserver(collect, evaluate);
  });
  return ɵbrandAsCraftSignal(() => {
    try {
      return result();
    } finally {
      if (activeSettledReadObserver)
        notices?.forEach(activeSettledReadObserver);
    }
  });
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
 *   answered by an `asyncStateNode`;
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
  const notice = noticeOfSettleable(source, resource);
  const read = computed(() => {
    const status = resource.status();

    if (resource.hasException()) {
      throw new CraftGenShortCircuit(
        resource.exceptions().list[0] as AnyCraftException,
        notice,
      );
    }

    if (status === 'exception') {
      throw resource.error?.();
    }

    const value = resource.value();

    if (value === undefined) {
      throw new CraftNotSettled(
        source,
        status === 'idle' ? 'idle' : 'loading',
        notice,
      );
    }

    // A value is there, but an indicator that replaces it is still owed its
    // minimum time on screen: the read stays suspended. Read after the
    // exception checks, so a failure is never withheld.
    if ((holdsByNotice.get(notice)?.() ?? 0) > 0) {
      throw new CraftNotSettled(source, 'loading', notice);
    }

    return value as Value;
  });
  return ɵbrandAsCraftSignal(() => {
    activeSettledReadObserver?.(notice);
    return read();
  }) as CraftSettledSignal<Value>;
}

type SettledReaderOf<Ref> = Ref extends {
  settledValue: YieldableReactiveValue<infer Value, any, any> &
    CraftSettledBrand<
      infer Source,
      infer Exceptions,
      infer ReloadSources,
      infer IdleSources
    >;
}
  ? YieldableReactiveValue<Value> &
      CraftSettledBrand<Source, Exceptions, ReloadSources, IdleSources>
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
 * - depend on the source's pending state — an `asyncStateNode` becomes mandatory in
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
  | CraftSettledReadMarkers<
      SettledReaderOf<Ref> extends CraftSettledBrand<infer Source, any>
        ? Source
        : never,
      CraftSettledExceptionsOf<SettledReaderOf<Ref>>,
      CraftSettledReloadSourcesOf<SettledReaderOf<Ref>>,
      CraftSettledIdleSourcesOf<SettledReaderOf<Ref>>,
      SettledOriginsOf<Ref['settledValue']>
    >
  | ReactiveReadRequest,
  SettledReaderOf<Ref> extends YieldableReactiveValue<infer Value>
    ? Value
    : never,
  unknown
> {
  type Value =
    SettledReaderOf<Ref> extends YieldableReactiveValue<infer T> ? T : never;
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
export function attachCraftSettledValue(
  name: string,
  ref: object,
  kind?: CraftSettledSourceKind,
): void {
  if ('settledValue' in ref) return;
  if (kind) {
    kindsByResource.set(ref, kind);
    const inner = (ref as { readonly resource?: unknown }).resource;
    if (typeof inner === 'object' && inner !== null)
      kindsByResource.set(inner, kind);
  }

  // `ref` is an `object`: a plain downcast to the members read below.
  const resource = ref as SettleableResource & {
    readonly isLoading?: unknown;
    readonly resource?: Record<string, unknown>;
  };
  const owner = { name, resource };
  for (const handle of [resource, resource.resource]) {
    if (!handle) continue;
    registerPhaseSignal(handle.value, owner);
    registerPhaseSignal(handle.status, owner);
    registerPhaseSignal(handle.isLoading, owner);
  }

  let cached: CraftSettledSignal<unknown> | undefined;
  Object.defineProperty(ref, 'settledValue', {
    get: () => (cached ??= craftSettledValue(name, resource)),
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
