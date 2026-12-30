import {
  DestroyRef,
  ɵdataEffect,
  inject,
  runInCraftContext,
  untracked,
  type CraftInjector,
} from './host/craft-compat';
import { ɵwithoutReactiveMembers, ɵcraftValueService } from './craft-service';
import { ɵHOST_TAG_LIST } from './craft-service';
import { ɵcurrentInjector, ɵloopGuardPrimitiveCreated } from './loop-guard';
import { ɵwithCraftReplay } from './craft-replay';
import { ɵinjectCraftRenderIdentity } from './craft-render-identity';
import { isCraftException } from './craft-exception';
import type { ResourceAttemptEvents } from './resource-attempt-events';

/**
 * Primitives that hold a value the registry can read back and write into.
 * `source$` is deliberately absent: an event stream has no state to restore.
 */
export type CraftPrimitiveKind =
  | 'state'
  | 'query'
  | 'mutation'
  | 'asyncProcess'
  | 'queryParams';

/**
 * One addressable primitive instance.
 *
 * The address is the host-tag chain plus the primitive's own name, which is
 * already unique per INSTANCE: `provideHostName` stamps a creation ordinal on
 * every component tag, so two rows of the same list read as
 * `component:Row#1 / …` and `component:Row#2 / …`.
 *
 * That ordinal is stable for the lifetime of a session but not across reloads,
 * and a row destroyed and re-created takes a new one. It is enough to replay a
 * machine inside one session; it is not a persistence key.
 */
export type CraftPrimitiveEntry = Readonly<{
  address: string;
  kind: CraftPrimitiveKind;
  name: string;
  hostTags: readonly string[];
  read(): unknown;
  write(value: unknown): void;
  restoreError?(error: unknown): void;
  /** Puts a recorded Craft exception back, for a replay. */
  restoreException?(marker: CraftExceptionMarker): void;
  status?(): string;
  error?(): unknown;
  /**
   * The Craft exception the primitive currently ends in, when it has one. A
   * query whose loader returned an exception keeps `undefined` as its value,
   * so the outcome is only visible here.
   */
  exception?(): unknown;
  /** Explicit opt-out from SSR transfer for secrets and private history. */
  transfer?: boolean;
  /**
   * True when the instance lives in a `forNode` row. Its address only counts
   * creations, so it does not tell which row it is.
   */
  repeated?(): boolean;
  /**
   * Re-runs the primitive's loader, when it has one. A resource the snapshot
   * does not cover is reloaded rather than left showing data that belongs to
   * another parameter.
   */
  reload?(): boolean;
}>;

/** A value snapshot of part of the registry, keyed by address. */
export type CraftPrimitiveSnapshot = Readonly<Record<string, unknown>>;

/**
 * What a capture records for a primitive that ended in a Craft exception: the
 * tag and a JSON-safe copy of the payload, so a recipe can assert on
 * `payload.message`. It describes an outcome, not a value — a restore never
 * writes it back into the primitive.
 */
export type CraftExceptionMarker = Readonly<{
  $craftException: string;
  scope?: string;
  identifier?: string;
  payload: unknown;
}>;

export function ɵisCraftExceptionMarker(
  value: unknown,
): value is CraftExceptionMarker {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as { $craftException?: unknown }).$craftException === 'string'
  );
}

function craftExceptionMarker(exception: unknown): CraftExceptionMarker {
  const source = exception as {
    _tag?: unknown;
    scope?: unknown;
    identifier?: unknown;
    payload?: unknown;
  };
  return {
    $craftException:
      typeof source._tag === 'string' ? source._tag : 'CraftException',
    ...(typeof source.scope === 'string' ? { scope: source.scope } : {}),
    ...(typeof source.identifier === 'string'
      ? { identifier: source.identifier }
      : {}),
    payload: toJsonSafe(source.payload, new WeakSet()),
  };
}

/**
 * An error of any realm. The `DOMException` of an iframe is no instance of this
 * `Error`, and its name and message are getters a plain copy would lose.
 */
function isErrorObject(value: object): value is Error {
  return (
    value instanceof Error ||
    /^\[object (Error|DOMException)\]$/.test(
      Object.prototype.toString.call(value),
    )
  );
}

/**
 * A copy that survives JSON: errors keep their name and message, cycles and
 * functions are dropped, an invalid Date becomes the string `'Invalid Date'`
 * (what `String()` gives it) instead of failing the whole capture.
 */
function toJsonSafe(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol')
    return undefined;
  if (typeof value !== 'object') {
    return typeof value === 'number' && !Number.isFinite(value)
      ? String(value)
      : value;
  }
  if (seen.has(value)) return undefined;
  seen.add(value);
  try {
    if (isErrorObject(value)) {
      return { name: value.name, message: value.message };
    }
    if (value instanceof Date)
      return Number.isNaN(value.getTime())
        ? 'Invalid Date'
        : value.toISOString();
    if (Array.isArray(value)) {
      return value.map((item) => toJsonSafe(item, seen) ?? null);
    }
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const safe = toJsonSafe(item, seen);
      if (safe !== undefined) copy[key] = safe;
    }
    return copy;
  } finally {
    seen.delete(value);
  }
}
export type CraftPrimitiveRestoreMetadata = Readonly<
  Record<string, Readonly<{ status?: string; error?: unknown }>>
>;

class CraftPrimitiveRegistryState {
  private readonly entries = new Map<string, CraftPrimitiveEntry>();
  private readonly changeListeners = new Set<(address: string) => void>();
  private readonly occurrences = new Map<string, number>();
  private readonly primedValues = new Map<string, unknown>();
  /** Every address the server rendered, by declaration, while they matter. */
  private readonly primedInstances = new Map<string, Set<string>>();
  /** Writes of the current task, per declaration, that can be taken back. */
  private readonly unverifiedPrimes = new Map<string, (() => void)[]>();
  private readonly replaySnapshotValues = new Map<string, unknown>();
  private readonly replaySnapshotMetadata = new Map<
    string,
    Readonly<{ status?: string; error?: unknown }>
  >();
  /** Public primitive ref → address, so a caller can name what it holds. */
  private readonly addresses = new WeakMap<object, string>();

  /** Associates the ref an application holds with its registered address. */
  link(ref: unknown, address: string): void {
    if (
      ref !== null &&
      (typeof ref === 'object' || typeof ref === 'function')
    ) {
      this.addresses.set(ref as object, address);
    }
  }

  /**
   * The address of a primitive from the ref an application holds — how a
   * feature names a primitive declared outside the host it is scoped to.
   */
  addressOf(ref: unknown): string | undefined {
    return ref !== null &&
      (typeof ref === 'object' || typeof ref === 'function')
      ? this.addresses.get(ref as object)
      : undefined;
  }

  /**
   * Registers one instance under `base`, suffixed with an occurrence number.
   *
   * The counter only ever grows: an address is never handed out twice, even
   * after the instance holding it is destroyed. A snapshot captured against
   * `…#2` can therefore never be restored into a different primitive that
   * happened to take the freed slot — it simply finds nothing.
   */
  register(
    base: string,
    entry: Omit<CraftPrimitiveEntry, 'address'>,
  ): {
    readonly address: string;
    readonly release: () => void;
  } {
    const occurrence = (this.occurrences.get(base) ?? 0) + 1;
    this.occurrences.set(base, occurrence);
    const address = `${base}#${occurrence}`;
    const registered: CraftPrimitiveEntry = {
      ...entry,
      address,
      // A captured exception marker describes how the primitive ended; it is
      // not a value of the primitive. Every writer (restore, prime, a machine
      // rewinding its history) goes through here, so none can put it back.
      write: (value) => {
        if (!ɵisCraftExceptionMarker(value)) entry.write(value);
      },
    };
    const exactReplayAddress = this.replaySnapshotValues.has(address)
      ? address
      : undefined;
    const hasEquivalentLivePrimitive =
      // Only a snapshot has a value to withhold, and most sessions have none:
      // do not walk every live primitive for each one created.
      this.replaySnapshotValues.size > 0 && this.hasLiveEquivalent(address);
    // A normalized replay address can identify a primitive only across
    // lifetimes. While an equivalent instance is still registered, the value
    // belongs to that instance; a route swap may create its replacement
    // before DestroyRef releases the old instance. Exact addresses remain
    // unambiguous and can still be restored in that case.
    const replayAddress =
      exactReplayAddress ??
      (hasEquivalentLivePrimitive
        ? undefined
        : this.resolveReplaySnapshotAddress(address));
    this.entries.set(address, registered);
    if (replayAddress !== undefined) {
      this.applyRestoredValue(
        registered,
        this.replaySnapshotValues.get(replayAddress),
        this.replaySnapshotMetadata.get(replayAddress),
      );
    } else {
      this.primeEntry(registered);
    }

    return {
      address,
      release: () => {
        if (this.entries.get(address) === registered) {
          this.entries.delete(address);
          // A recorded value belongs to this primitive instance's lifetime.
          // Keeping it after teardown would match the same ordinal-free
          // address when a route recreates its component and resurrect stale
          // local state instead of the primitive's initializer value.
          const replaySnapshotAddress =
            this.resolveReplaySnapshotAddress(address);
          if (replaySnapshotAddress !== undefined) {
            this.replaySnapshotValues.delete(replaySnapshotAddress);
            this.replaySnapshotMetadata.delete(replaySnapshotAddress);
          }
        }
      },
    };
  }

  private hasLiveEquivalent(address: string): boolean {
    const normalized = ɵnormalizePrimitiveAddress(address);
    return [...this.entries.keys()].some(
      (candidate) => ɵnormalizePrimitiveAddress(candidate) === normalized,
    );
  }

  list(): readonly CraftPrimitiveEntry[] {
    return [...this.entries.values()];
  }

  get(address: string): CraftPrimitiveEntry | undefined {
    return this.entries.get(address);
  }

  onChange(listener: (address: string) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  publishChange(address: string): void {
    if (!this.entries.has(address)) return;
    for (const listener of this.changeListeners) listener(address);
  }

  /**
   * Every entry whose host-tag chain starts with `hostTags` — the primitives a
   * given host owns, transitively. An empty prefix matches the whole app.
   */
  under(hostTags: readonly string[]): readonly CraftPrimitiveEntry[] {
    return this.list().filter((entry) =>
      hostTags.every((tag, index) => entry.hostTags[index] === tag),
    );
  }

  /**
   * Reads the current value of the given entries. A primitive that ended in a
   * Craft exception — exposed by `exception()`, returned or thrown by
   * `read()` — is captured as a {@link CraftExceptionMarker}. Any other
   * primitive that throws on read (a suspended resource, a computation in
   * error) contributes nothing rather than failing the whole capture.
   */
  capture(
    entries: readonly CraftPrimitiveEntry[] = this.list(),
  ): CraftPrimitiveSnapshot {
    const snapshot: Record<string, unknown> = {};
    for (const entry of entries) {
      let exception: unknown;
      try {
        exception = entry.exception?.();
      } catch {
        exception = undefined;
      }
      if (isCraftException(exception)) {
        snapshot[entry.address] = craftExceptionMarker(exception);
        continue;
      }
      try {
        const value = entry.read();
        snapshot[entry.address] = isCraftException(value)
          ? craftExceptionMarker(value)
          : value;
      } catch (error) {
        // A value that cannot be read cannot be restored either; an exception
        // is still an outcome worth recording.
        if (isCraftException(error)) {
          snapshot[entry.address] = craftExceptionMarker(error);
        }
      }
    }
    return snapshot;
  }

  /**
   * Writes a captured snapshot back. Addresses the registry no longer knows
   * are skipped: a row that has been destroyed since the capture has nothing
   * to restore into.
   */
  restore(
    snapshot: CraftPrimitiveSnapshot,
    metadata?: CraftPrimitiveRestoreMetadata,
  ): void {
    // A thrown error leaves no readable value: its address is only in the
    // metadata.
    const failures = Object.keys(metadata ?? {}).filter(
      (address) =>
        !(address in snapshot) && metadata?.[address]?.error !== undefined,
    );
    for (const [address, value] of [
      ...Object.entries(snapshot),
      ...failures.map((address) => [address, undefined] as const),
    ]) {
      this.replaySnapshotValues.set(address, value);
      const result = metadata?.[address];
      if (result) this.replaySnapshotMetadata.set(address, result);
      else this.replaySnapshotMetadata.delete(address);
      const entry = this.resolveReplayEntry(address);
      if (entry) this.applyRestoredValue(entry, value, result);
    }
  }

  /**
   * Restores current entries and remembers future ones. Used by hydration,
   * where primitives are constructed during the first component render.
   *
   * `instances` lists every address the snapshot's author had for what it
   * sends, and `withheld` those it kept because they are repeated. A value is
   * only taken when the identity is certain: one instance on each side, none
   * in a `forNode` row. Their ordinals may differ.
   */
  prime(
    snapshot: CraftPrimitiveSnapshot,
    instances: readonly string[] = Object.keys(snapshot),
    withheld: readonly string[] = [],
  ): void {
    const concerned = new Set(
      [...Object.keys(snapshot), ...withheld].map(ɵnormalizePrimitiveAddress),
    );
    const addresses = [...instances, ...withheld];
    for (const address of addresses) {
      const declaration = ɵnormalizePrimitiveAddress(address);
      if (!concerned.has(declaration)) continue;
      const known = this.primedInstances.get(declaration);
      if (known) known.add(address);
      else this.primedInstances.set(declaration, new Set([address]));
    }
    for (const [address, value] of Object.entries(snapshot)) {
      this.primedValues.set(address, value);
    }
    for (const address of addresses) {
      const entry = this.entries.get(address);
      if (entry) this.primeEntry(entry);
    }
  }

  private primeEntry(entry: CraftPrimitiveEntry): void {
    // Only a hydration primes values: without one, no address to compare.
    if (this.primedInstances.size === 0) return;
    const declaration = ɵnormalizePrimitiveAddress(entry.address);
    const instances = this.primedInstances.get(declaration);
    if (!instances) return;

    let writes = this.unverifiedPrimes.get(declaration);
    if (!writes) {
      this.unverifiedPrimes.set(declaration, (writes = []));
      queueMicrotask(() => this.verifyPrimes(declaration));
    }

    if (instances.size !== 1 || entry.repeated?.()) return;
    const [source] = instances;
    if (!this.primedValues.has(source)) return;

    let previous: Readonly<{ value: unknown }> | undefined;
    try {
      previous = { value: entry.read() };
    } catch {
      // A resource with nothing to read yet: reloading is all it takes.
    }
    const value = this.primedValues.get(source);
    this.primedValues.delete(source);
    ɵwithCraftReplay(() => entry.write(value));
    writes.push(() => {
      if (this.entries.get(entry.address) !== entry) return;
      if (previous) ɵwithCraftReplay(() => entry.write(previous.value));
      // Outside the replay scope, which would keep the loader from running.
      entry.reload?.();
    });
  }

  /**
   * Only here are all the primitives of the render known. A second instance
   * means the first one was written before it could be seen to be repeated.
   */
  private verifyPrimes(declaration: string): void {
    const writes = this.unverifiedPrimes.get(declaration) ?? [];
    this.unverifiedPrimes.delete(declaration);
    const server = this.primedInstances.get(declaration);
    if (!server) return;

    const client = [...this.entries.values()].filter(
      (entry) => ɵnormalizePrimitiveAddress(entry.address) === declaration,
    );
    const certain =
      client.length === 0 ||
      (server.size === 1 && client.length === 1 && !client[0].repeated?.());
    if (!certain) {
      for (const takeBack of writes) takeBack();
      console.warn(
        `CRAFT_TRANSFER_PRIMING_UNMATCHED: "${declaration}" is repeated (${server.size} instance(s) on the server, ${client.length} in the browser, in forNode rows or under one name), so nothing tells which instance is which. None keeps a transferred value: each starts from its initializer or loads again. Hold that data in one primitive above the repeated part.`,
      );
    }
    if (
      !certain ||
      ![...server].some((address) => this.primedValues.has(address))
    ) {
      for (const address of server) this.primedValues.delete(address);
      this.primedInstances.delete(declaration);
    }
  }

  /**
   * Component creation ordinals vary after a reload. Replay may use the
   * ordinal-free address only when it points to exactly one live primitive;
   * repeated rows stay ambiguous and are never guessed.
   */
  private resolveReplayEntry(address: string): CraftPrimitiveEntry | undefined {
    const exact = this.entries.get(address);
    if (exact) return exact;
    const normalized = ɵnormalizePrimitiveAddress(address);
    const matches = [...this.entries.values()].filter(
      (entry) => ɵnormalizePrimitiveAddress(entry.address) === normalized,
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  clearReplaySnapshots(): void {
    this.replaySnapshotValues.clear();
    this.replaySnapshotMetadata.clear();
  }

  private resolveReplaySnapshotAddress(address: string): string | undefined {
    if (this.replaySnapshotValues.size === 0) return undefined;
    if (this.replaySnapshotValues.has(address)) return address;
    const normalized = ɵnormalizePrimitiveAddress(address);
    const matches = [...this.replaySnapshotValues.keys()].filter(
      (candidate) => ɵnormalizePrimitiveAddress(candidate) === normalized,
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  private applyRestoredValue(
    entry: CraftPrimitiveEntry,
    value: unknown,
    metadata?: Readonly<{ status?: string; error?: unknown }>,
  ): void {
    // A replay also says how the primitive ended. `write` cannot put a failure
    // back: it ignores markers, so that a snapshot or a checkpoint never does.
    const failed =
      metadata?.status === 'exception' || metadata?.status === 'error';
    if (
      metadata?.status === 'exception' &&
      entry.restoreException &&
      ɵisCraftExceptionMarker(value)
    ) {
      ɵwithCraftReplay(() => entry.restoreException?.(value));
    } else if (
      failed &&
      entry.restoreError &&
      (metadata.status === 'error' || metadata.error !== undefined)
    ) {
      ɵwithCraftReplay(() => entry.restoreError!(metadata.error));
    } else {
      ɵwithCraftReplay(() => entry.write(value));
    }
  }
}

/**
 * The identity of a primitive across two lifetimes: its host chain and name,
 * without the creation ordinals. It names a declaration, not an instance.
 *
 * @internal
 */
export function ɵnormalizePrimitiveAddress(address: string): string {
  return address
    .split(' / ')
    .map((part) => part.replace(/#\d+$/, ''))
    .join(' / ');
}

const craftPrimitiveRegistryService = ɵcraftValueService(
  { name: 'CraftPrimitiveRegistry', providedIn: 'global' },
  () => ɵwithoutReactiveMembers(new CraftPrimitiveRegistryState()),
) as unknown as {
  CraftPrimitiveRegistry: () => Generator<
    never,
    CraftPrimitiveRegistryState,
    unknown
  >;
  CRAFT_PRIMITIVE_REGISTRY_META_DATA: { inject(): CraftPrimitiveRegistryState };
};

export type CraftPrimitiveRegistry = CraftPrimitiveRegistryState;
export const CraftPrimitiveRegistry =
  craftPrimitiveRegistryService.CraftPrimitiveRegistry;
export const ɵinjectCraftPrimitiveRegistry = (): CraftPrimitiveRegistry =>
  craftPrimitiveRegistryService.CRAFT_PRIMITIVE_REGISTRY_META_DATA.inject();

/** Clears session snapshots retained for resources created later in a replay. */
export function ɵclearCraftPrimitiveReplaySnapshots(
  registry: CraftPrimitiveRegistry,
): void {
  registry.clearReplaySnapshots();
}

/** Builds the address of a primitive from its host chain and its own name. */
export function ɵcraftPrimitiveAddress(
  hostTags: readonly string[],
  kind: CraftPrimitiveKind,
  name: string,
): string {
  return [...hostTags, `${kind}:${name}`].join(' / ');
}

type RegisterOptions = Readonly<{
  kind: CraftPrimitiveKind;
  name: string;
  read(): unknown;
  write(value: unknown): void;
  restoreError?(error: unknown): void;
  restoreException?(marker: CraftExceptionMarker): void;
  reload?(): boolean;
  status?(): string;
  error?(): unknown;
  exception?(): unknown;
  transfer?: boolean;
  /** The loader runs of a resource, for the dev loop guard. */
  attempts?: ResourceAttemptEvents;
  /** Resolved from the ambient injection context when omitted. */
  injector?: CraftInjector;
}>;

/** What a primitive gets back from registering itself. */
export type CraftPrimitiveRegistration = Readonly<{
  /** Associates the public ref with this registration. */
  link(ref: unknown): void;
}>;

/** Only `forNode` names a segment of the render identity `item:<key>`. */
function isInForRow(injector: CraftInjector): boolean {
  try {
    return runInCraftContext(injector, () =>
      ɵinjectCraftRenderIdentity(),
    ).path.some((segment) => segment.startsWith('item:'));
  } catch {
    // No render identity: the primitive was not created by a template.
    return false;
  }
}

/**
 * Registers a primitive instance so tooling can read and write it by address.
 * Called by the primitives themselves at creation; a no-op when no injection
 * context is available, so a primitive built outside one keeps working.
 */
export function ɵregisterCraftPrimitive(
  options: RegisterOptions,
): CraftPrimitiveRegistration {
  const registry = (() => {
    try {
      return options.injector
        ? runInCraftContext(options.injector, () =>
            ɵinjectCraftPrimitiveRegistry(),
          )
        : ɵinjectCraftPrimitiveRegistry();
    } catch {
      return null;
    }
  })();
  if (!registry) return { link: () => undefined };

  const hostTags = (() => {
    try {
      return options.injector
        ? options.injector.get(ɵHOST_TAG_LIST, [] as readonly string[])
        : (inject(ɵHOST_TAG_LIST, { optional: true }) ?? []);
    } catch {
      return [] as readonly string[];
    }
  })();

  const injector = options.injector ?? ɵcurrentInjector();

  // The dev loop guard counts creations here, before the instance exists: a
  // tripped circuit breaker throws, and a refused instance must leave no entry.
  const tracking = ɵloopGuardPrimitiveCreated({
    kind: options.kind,
    name: options.name,
    hostTags,
    ...(options.status ? { status: options.status } : {}),
    ...(options.attempts ? { attempts: options.attempts } : {}),
    injector,
  });

  const { address, release } = registry.register(
    ɵcraftPrimitiveAddress(hostTags, options.kind, options.name),
    {
      kind: options.kind,
      name: options.name,
      hostTags,
      read: options.read,
      write: options.write,
      ...(options.restoreError ? { restoreError: options.restoreError } : {}),
      ...(options.restoreException
        ? { restoreException: options.restoreException }
        : {}),
      ...(options.reload ? { reload: options.reload } : {}),
      ...(options.status ? { status: options.status } : {}),
      ...(options.error ? { error: options.error } : {}),
      ...(options.exception ? { exception: options.exception } : {}),
      // Aucun défaut ici : le transfert d'une primitive est une décision de
      // la politique de sécurité de l'application, pas du framework.
      ...(options.transfer === undefined ? {} : { transfer: options.transfer }),
      // Asked only when a value is sent or received, never by a plain render.
      ...(injector ? { repeated: () => isInForRow(injector) } : {}),
    },
  );

  let destroyRef: DestroyRef | null = null;
  try {
    destroyRef = options.injector
      ? options.injector.get(DestroyRef, null)
      : (inject(DestroyRef, { optional: true }) ?? null);
  } catch {
    destroyRef = null;
  }
  const effectInjector =
    options.kind !== 'queryParams'
      ? (options.injector ?? ɵcurrentInjector())
      : undefined;
  type Observed = Readonly<{
    value: unknown;
    status?: string;
    error?: unknown;
    exception?: unknown;
  }>;
  const observe = (): Observed => ({
    value: options.read(),
    ...(options.status ? { status: options.status() } : {}),
    ...(options.error ? { error: options.error() } : {}),
    ...(options.exception ? { exception: options.exception() } : {}),
  });
  let previous: Observed;
  let hasPrevious = false;
  try {
    // Only changeWatch owns these dependencies. Subscribing the registering
    // component here would recreate an inline query whenever it settles.
    previous = untracked(observe);
    hasPrevious = true;
  } catch {
    // An unsettled resource becomes observable once its value is readable.
  }
  const changeWatch = effectInjector
    ? ɵdataEffect(
        () => {
          let current: Observed;
          try {
            current = observe();
          } catch {
            return;
          }
          if (!hasPrevious) {
            previous = current;
            hasPrevious = true;
            return;
          }
          if (
            Object.is(previous.value, current.value) &&
            previous.status === current.status &&
            Object.is(previous.error, current.error) &&
            Object.is(previous.exception, current.exception)
          )
            return;
          previous = current;
          if (
            options.kind !== 'state' &&
            current.status !== 'resolved' &&
            current.status !== 'error' &&
            current.status !== 'exception'
          )
            return;
          registry.publishChange(address);
        },
        { injector: effectInjector },
      )
    : undefined;
  if (destroyRef) {
    destroyRef.onDestroy(() => {
      changeWatch?.destroy();
      release();
      tracking?.release();
    });
  } else {
    // Nothing tells when it ends, so it cannot be judged as leaked.
    tracking?.release();
  }

  return { link: (ref: unknown) => registry.link(ref, address) };
}
