import {
  computed,
  effect,
  endBatch,
  getActiveSub,
  setActiveSub,
  signal,
  startBatch,
} from 'alien-signals';
import { RAW_REACTIVE_VALUE } from '../reactive-read';
import {
  ɵreattachComputed,
  ɵreleaseIfUnwatched,
  ɵtrackComputedNode,
  type ɵReleasableComputed,
} from './craft-computed-release';
import {
  ɵinstallInjectorReserves,
  type ɵReserveInjector,
} from './craft-injector-reserves';

// alien-signals v3 flushes effects synchronously. Outlet view-transition
// swaps also run CRAFT_SYNC_TEMPLATE_FLUSH inside startViewTransition.
export const CRAFT_SIGNAL = Symbol('craft-signal');

export interface CraftSignal<T> {
  (): T;
  readonly [CRAFT_SIGNAL]: true;
}

export type CraftWritableSignal<T> = CraftSignal<T> & {
  set(value: T): void;
  update(fn: (value: T) => T): void;
  asReadonly(): CraftSignal<T>;
};

type CraftSignalOptions<T> = {
  readonly equal?: (a: T, b: T) => boolean;
  readonly debugName?: string;
};

type CraftWatchOptions = {
  readonly debugName?: string;
  readonly injector?: unknown;
  readonly manualCleanup?: boolean;
  /** Names the effect in a cycle error. */
  readonly ɵnaming?: ɵEffectNaming;
};

export function ɵbrandAsCraftSignal<T>(value: () => T): CraftSignal<T> {
  return brand(value) as CraftSignal<T>;
}

function brand<T, SignalType extends () => T>(value: SignalType): SignalType {
  Object.defineProperties(value, {
    [CRAFT_SIGNAL]: {
      value: true,
      enumerable: false,
    },
    [RAW_REACTIVE_VALUE]: {
      value,
      enumerable: false,
    },
  });
  return value;
}

function withAsReadonly<T>(
  value: CraftWritableSignal<T> | CraftSignal<T>,
): typeof value {
  const writable = value as CraftWritableSignal<T>;
  if (typeof writable.asReadonly !== 'function') {
    writable.asReadonly = () => value;
  }
  return value;
}

// --- Publication: net-change batches and isolated watcher failures ----------
//
// Both live here because every write funnels through `publishBox`.

type Box<T> = { value: T };
type BoxCell<T> = { (): Box<T>; (box: Box<T>): void };

// A cell and the last box written to it. Reading the cell would commit a write
// still pending in alien-signals, and with it the baseline a batch compares
// against, so `set` decides from `ɵbox`, never from a read.
type BoxSlot<T> = { ɵraw: BoxCell<T>; ɵbox: Box<T> };

// Depth of user-level `craftBatch` calls (alien's own depth is not readable).
let batchDepth = 0;
// Cells written in the open batch, each with what restores its original box
// when the net result is the original value. A restore costs nothing to
// alien-signals: the cell's committed value is the box it already published, so
// writing it back is seen as "unchanged" and the effects stay asleep.
const batchOrigins = new Map<object, () => void>();

// Watchers currently running, and the errors they threw. alien-signals aborts
// its flush at the first throwing effect and leaves the queued ones asleep, so
// every watcher body is caught here and the failures are re-raised once the
// publication is over, at the write that caused it.
let runningWatchers = 0;
const watcherFailures: unknown[] = [];

function raiseWatcherFailures(): void {
  drainOwedRuns?.();
  // While owed runs are running, what fails waits for the last of them: a
  // throw here would leave the others behind.
  if (
    runningOwed ||
    runningWatchers ||
    flushedRuns ||
    batchDepth ||
    !watcherFailures.length ||
    runningDue
  ) {
    return;
  }
  const [first, ...rest] = watcherFailures.splice(0);
  throw rest.length
    ? new AggregateError([first, ...rest], 'Several watchers failed')
    : first;
}

function publishBox<T>(
  slot: BoxSlot<T>,
  next: T,
  equal: (a: T, b: T) => boolean,
): void {
  if (batchDepth && !batchOrigins.has(slot)) {
    const origin = slot.ɵbox;
    batchOrigins.set(slot, () => {
      if (slot.ɵbox !== origin && equal(origin.value, slot.ɵbox.value)) {
        slot.ɵbox = origin;
        slot.ɵraw(origin);
      }
    });
  }
  openPublication();
  slot.ɵbox = { value: next };
  slot.ɵraw(slot.ɵbox);
  drainHeldBatchEnds();
  raiseWatcherFailures();
}

function restoreUnchangedBatchWrites(): void {
  const restores = [...batchOrigins.values()];
  batchOrigins.clear();
  for (const restore of restores) restore();
}

export function craftSignal<T>(
  initial: T,
  options?: CraftSignalOptions<T>,
): CraftWritableSignal<T> {
  // The value travels in a fresh box on every accepted write. alien-signals
  // compares the stored value by identity and drops a write that does not
  // change it — which would silently override `equal`, the very option callers
  // use to publish an in-place mutation (`map.set(k, v); return map`). Boxing
  // makes `equal` the only thing that decides whether a write propagates.
  const box = { value: initial };
  const slot: BoxSlot<T> = { ɵraw: signal(box), ɵbox: box };
  const equal = options?.equal ?? Object.is;
  const read = () => slot.ɵraw().value;
  const value = (() => read()) as CraftWritableSignal<T>;
  value.set = (next) => {
    if (equal(slot.ɵbox.value, next)) return;
    if (activeRerun) activeRerun.wrote = true;
    publishBox(slot, next, equal);
  };
  value.update = (update) => value.set(update(slot.ɵbox.value));
  const branded = brand(value);
  branded.asReadonly = () => craftComputed(() => branded());
  return branded;
}

/**
 * A renderer-private reactive cell: read, `set`, `update` — nothing else.
 *
 * Same kernel and same write semantics as {@link craftSignal} with its default
 * equality: `Object.is` decides, the value travels in a fresh box on every
 * accepted write, the comparison read inside `set`/`update` is untracked, and
 * writes join the ambient `craftBatch`. What it leaves out is what only a
 * value handed to application code needs: the Craft signal brand, the raw
 * reactive marker, the extra read wrapper and `asReadonly`.
 *
 * Never hand one to application code or store one where a public signal is
 * expected: it is not recognized as a signal (`isSignal` is false).
 */
export type ɵCraftPrivateCell<T> = (() => T) & {
  set(value: T): void;
  update(fn: (value: T) => T): void;
};

type PrivateCell<T> = ɵCraftPrivateCell<T> & BoxSlot<T>;

// Shared by every cell: a cell is called as `cell.set(...)`, never detached.
function setPrivateCell<T>(this: PrivateCell<T>, next: T): void {
  if (!Object.is(this.ɵbox.value, next)) publishBox(this, next, Object.is);
}

function updatePrivateCell<T>(
  this: PrivateCell<T>,
  update: (value: T) => T,
): void {
  this.set(update(this.ɵbox.value));
}

export function ɵcraftPrivateCell<T>(initial: T): ɵCraftPrivateCell<T> {
  const box = { value: initial };
  const raw = signal(box);
  const cell = (() => raw().value) as PrivateCell<T>;
  cell.ɵraw = raw;
  cell.ɵbox = box;
  cell.set = setPrivateCell;
  cell.update = updatePrivateCell;
  return cell;
}

/**
 * A computation's outcome, value or throw. Craft signals suspension
 * (`CraftNotSettled`) and business exceptions (`CraftGenShortCircuit`) by
 * throwing out of a computation, and alien-signals leaves a getter that threw
 * marked CLEAN with its value never assigned — every later read would then hand
 * back a stale value (or `undefined`) instead of raising again. Settling the
 * throw into a value keeps the node honest: it is cached, re-raised on read,
 * and invalidated by the same dependencies as a normal result.
 */
type CraftSettlement<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

export function craftComputed<T>(compute: () => T): CraftSignal<T>;
export function craftComputed<T>(
  compute: () => T,
  options: CraftSignalOptions<T>,
): CraftSignal<T>;
export function craftComputed<T>(
  compute: () => T,
  options?: CraftSignalOptions<T>,
): CraftSignal<T> {
  const equal = options?.equal ?? Object.is;
  let hasPrevious = false;
  const derived = computed<CraftSettlement<T>>((previous) => {
    ɵtrackComputedNode(record);
    let next: CraftSettlement<T>;
    try {
      next = { ok: true, value: compute() };
    } catch (error) {
      next = { ok: false, error };
    }
    // Identity is preserved only between two equal VALUES: a throw is never
    // equal to anything, so a recovering computation always notifies.
    const result =
      hasPrevious &&
      previous?.ok &&
      next.ok &&
      equal(previous.value, next.value)
        ? previous
        : next;
    hasPrevious = true;
    return result;
  });
  const record: ɵReleasableComputed = { derived, queued: false };
  const value = (() => {
    if (record.sources) ɵreattachComputed(record);
    const settlement = derived();
    if (!record.node?.subs && !record.queued && !getActiveSub()) {
      ɵreleaseIfUnwatched(record);
    }
    // A computed read from inside its own first evaluation has nothing settled
    // yet, and alien-signals hands back the node's still-unassigned value. That
    // is a cycle in the graph, and it stays the caller's to resolve — but it
    // reads as `undefined`, exactly as it did before outcomes were boxed, and
    // not as a TypeError raised in here about a wrapper the caller never saw.
    if (settlement === undefined) return undefined as T;
    if (!settlement.ok) throw settlement.error;
    return settlement.value;
  }) as CraftSignal<T>;
  return withAsReadonly(brand(value)) as CraftSignal<T>;
}

export function craftLinkedSignal<T>(options: {
  source: () => unknown;
  computation: () => T;
  equal?: (a: T, b: T) => boolean;
  debugName?: string;
}): CraftWritableSignal<T> {
  const revision = signal(0);
  const equal = options.equal ?? Object.is;
  let hasSource = false;
  let previousSource: unknown;
  let hasComputedValue = false;
  let localOverride = false;
  let localValue!: T;

  const settle = (previous: CraftSettlement<T> | undefined): T => {
    revision();
    const source = options.source();
    if (!hasSource || !Object.is(previousSource, source)) {
      hasSource = true;
      previousSource = source;
      localOverride = false;
    }
    if (localOverride) {
      return localValue;
    }
    const next = options.computation();
    const result =
      hasComputedValue && previous?.ok && equal(previous.value, next)
        ? previous.value
        : next;
    hasComputedValue = true;
    return result;
  };
  // Settled like `craftComputed`: a computation that threw must raise again on
  // every read, not hand back the value it had before.
  const derived = computed<CraftSettlement<T>>((previous) => {
    ɵtrackComputedNode(record);
    let value: T;
    try {
      value = settle(previous);
    } catch (error) {
      return { ok: false, error };
    }
    // The same value keeps the same settlement: nobody downstream is woken.
    return previous?.ok && Object.is(previous.value, value)
      ? previous
      : { ok: true, value };
  });
  const record: ɵReleasableComputed = { derived, queued: false };
  const value = (() => {
    if (record.sources) ɵreattachComputed(record);
    const settlement = derived();
    if (!record.node?.subs && !record.queued && !getActiveSub()) {
      ɵreleaseIfUnwatched(record);
    }
    if (settlement === undefined) return undefined as T;
    if (!settlement.ok) throw settlement.error;
    return settlement.value;
  }) as CraftWritableSignal<T>;
  value.set = (next) => {
    if (!hasSource) {
      previousSource = untracked(options.source);
      hasSource = true;
    }
    localValue = next;
    localOverride = true;
    if (activeRerun) activeRerun.wrote = true;
    openPublication();
    revision(untracked(() => revision()) + 1);
    drainHeldBatchEnds();
    raiseWatcherFailures();
  };
  value.update = (update) => value.set(update(untracked(value)));
  const branded = brand(value);
  branded.asReadonly = () => craftComputed(() => branded());
  return branded;
}

export function craftWatch(
  fn: () => void | (() => void),
  options?: CraftWatchOptions,
): { destroy(): void } {
  return watchWith(createEffect, fn, options);
}

/**
 * A {@link craftWatch} that hands each value of `read` to `deliver`, without
 * losing the one `deliver` writes itself: the kernel does not run an effect
 * again for a write made while it runs, so the value is read again once
 * `deliver` returns. A `deliver` that changes it at every call is a cycle.
 *
 * `read` is memoised, so that one which builds a new object at every call is
 * only a new value once something it read has changed. What it reads decides
 * alone whether that is a change: an object mutated in place still goes through.
 */
export function ɵcraftWatchValue<T>(
  read: () => T,
  deliver: (value: T) => void,
  options: { readonly name: string; readonly skipCurrent?: boolean },
): { destroy(): void } {
  const current = craftComputed(read, { equal: () => false });
  let starting = true;
  return craftWatch(() => {
    let value = current();
    if (starting) {
      starting = false;
      if (options.skipCurrent) return;
    }
    for (let count = 1; ; count++) {
      untracked(() => deliver(value));
      const latest = untracked(current);
      if (Object.is(latest, value)) return;
      if (count === MAX_RERUNS_PER_PUBLICATION) {
        throw new CraftReactiveCycleError(options.name);
      }
      value = latest;
    }
  });
}

/**
 * {@link craftWatch} for an effect that belongs to the view it is created in:
 * it is suspended while that view is kept in reserve (see {@link ɵReserve}).
 * A plain `craftWatch` never is: it is the plumbing of primitives and streams,
 * which keeps running.
 */
export function ɵcraftViewWatch(
  fn: () => void | (() => void),
  options?: CraftWatchOptions,
): { destroy(): void } {
  return watchWith(startEffect, fn, options);
}

/**
 * {@link craftWatch} for the data of a primitive (a cache, a persistence, a
 * reaction to a source). It keeps running while the view it is created in is
 * kept in reserve, but in a reserve it waits for the flush to be over like the
 * effects of the view, so that what guards it runs first.
 */
export function ɵcraftDataWatch(
  fn: () => void | (() => void),
  options?: CraftWatchOptions,
): { destroy(): void } {
  return watchWith(startDataEffect, fn, options);
}

function watchWith(
  start: typeof createEffect,
  fn: () => void | (() => void),
  options?: CraftWatchOptions,
): { destroy(): void } {
  // alien-signals has no injector ownership. The overload preserves the Task 2
  // call shape; boundary helpers remain responsible for injector teardown.
  // Detach watches from the currently active Alien subscriber so an
  // independently-owned watch is not disposed with a transient parent effect.
  let starting = true;
  let startFailure: { readonly error: unknown } | undefined;
  const destroy = untracked(() =>
    start(() => {
      runningWatchers++;
      try {
        return fn();
      } catch (error) {
        // A first run that fails never hands its handle out: the caller gets
        // the error and the watcher is dropped below, instead of staying
        // subscribed with nothing able to stop it.
        if (starting) startFailure = { error };
        else watcherFailures.push(error);
      } finally {
        runningWatchers--;
      }
    }, options?.ɵnaming),
  );
  starting = false;
  if (startFailure) {
    destroy();
    throw startFailure.error;
  }
  return { destroy };
}

/**
 * A kernel effect for a host that owns it and needs no cleanup registration:
 * `fn` runs now and after each change, detached from the active subscriber
 * like {@link craftWatch}. Returns what stops it. It is a view effect:
 * suspended with the reserve it is created in, like {@link ɵcraftViewWatch}.
 */
export function ɵcraftDetachedEffect(
  fn: () => void,
  naming?: ɵEffectNaming,
): () => void {
  const previous = setActiveSub();
  try {
    return startEffect(fn, naming);
  } finally {
    setActiveSub(previous);
  }
}

// Effects RE-running right now, at any depth of the stack.
//
// alien-signals runs them from a flush that loops over its queue, and does not
// queue a running effect for a write to a signal it has already read (it would
// loop on itself): the update is dropped, and nothing draws it until another
// change reaches that effect. So no other effect may run *inside* a running
// one. A `craftBatch` ended there used to do exactly that (`endBatch()` drains
// the queue): the router's watch, queued behind the outlet's render, committed
// the next page from inside it, and the outlet never drew it.
//
// The contract: a `craftBatch` ended inside an effect that re-runs from a flush
// drains its queue AFTER that effect returns, not before the batch returns
// (`craft-signal.spec.ts`, "a batch ended inside a running effect").
//
// The first run of an effect is not counted: nothing is flushing then, and a
// component rendering for the first time reads what its own batches wrote
// (`ssr-hydration.spec.ts`, "blocks for a declared query…" fails otherwise,
// with an hydration mismatch).
let flushedRuns = 0;

// alien-signals sets it on a running subscriber when something that run has
// already read is written. The kernel does not run the subscriber again.
const RECURSED = 8;
// And this one while the subscriber runs.
const RUNNING = 4;

/**
 * Whether a value the running effect has read was written while it ran. The
 * kernel will not run it again for that write: what it made of the old value
 * stays.
 */
export function ɵcraftRunWasReached(): boolean {
  const running = getActiveSub();
  return running !== undefined && (running.flags & RECURSED) !== 0;
}

// Everything an asked run needs is built by the first effect that asks: an
// application where none does, one without a router, does not ship it.
type AfterRun = (naming?: ɵEffectNaming) => void;
// Set by the run of the effect on top of the stack, when it asked.
let asked: AfterRun | undefined;
const askers = new WeakMap<object, () => void>();
// Read through a call: TypeScript would otherwise hold that the run, which it
// does not see writing `asked`, left it empty.
function takeAsked(): AfterRun | undefined {
  const taken = asked;
  asked = undefined;
  return taken;
}
// Runs owed; each answers whether it is done with.
const owedRuns: (() => boolean)[] = [];
let runningOwed = false;
let drainOwedRuns: (() => void) | undefined;

/**
 * Asks for the running effect to run once more, after this run, if what it has
 * read is written before it is over. For an effect that draws what may write
 * what it reads: the outlet of a router, and nothing else so far.
 */
export function ɵcraftRunAgainIfReached(): void {
  const running = getActiveSub();
  if (running === undefined) return;
  let ask = askers.get(running);
  if (!ask) {
    const wake = craftSignal(0);
    // Runs asked for in a row, each reached in turn.
    let inARow = 0;
    const after: AfterRun = (naming) => {
      if (!ɵcraftRunWasReached()) {
        inARow = 0;
        return;
      }
      owedRuns.push(() => {
        // Asked from inside a first run, which nothing counts: not yet.
        if (running.flags & RUNNING) return false;
        if (++inARow > MAX_RERUNS_PER_PUBLICATION) {
          inARow = 0;
          watcherFailures.push(
            new CraftReactiveCycleError(naming?.ɵeffectName() ?? 'an effect'),
          );
        } else {
          // Nothing hears it once the effect is stopped.
          wake.update((turn) => turn + 1);
        }
        return true;
      });
    };
    ask = () => {
      wake();
      asked = after;
    };
    askers.set(running, ask);
    drainOwedRuns = runOwed;
  }
  ask();
}

/** Runs what is owed once no effect is in the way, one after the other. */
function runOwed(): void {
  if (runningOwed || flushedRuns || runningWatchers) return;
  if (batchDepth || runningDue) return;
  runningOwed = true;
  try {
    for (let index = 0; index < owedRuns.length; ) {
      if (owedRuns[index]?.()) owedRuns.splice(index, 1);
      else index++;
    }
  } finally {
    runningOwed = false;
  }
}

/** Re-runs of ONE effect inside one publication before it is called a cycle. */
const MAX_RERUNS_PER_PUBLICATION = 100;
// One outermost write or batch, with every effect it wakes.
let publication = 0;
// Innermost effect re-running now. Only one that writes can close a cycle: a
// mere reader is woken as often as its source is written, which is legitimate.
type EffectReruns = {
  publication: number;
  count: number;
  wrote: boolean;
  // Only on the frames `ɵrunInReserve` opens: the frame of an ordinary effect
  // has none, so what it creates when it re-runs belongs to no reserve.
  reserve?: ɵReserve;
};
let activeRerun: EffectReruns | undefined;

/** A write or a batch made while nothing runs starts a count of its own. */
function openPublication(): void {
  if (!flushedRuns && !runningWatchers && !batchDepth && !closingBatch) {
    publication++;
  }
}

/** What names an effect in a cycle error, read only when one is raised. */
export type ɵEffectNaming = { ɵeffectName(): string };

export class CraftReactiveCycleError extends Error {
  readonly code = 'CRAFT_REACTIVE_CYCLE';
  readonly effect: string;
  constructor(effectName: string) {
    super(
      `Reactive cycle: ${effectName} ran ${MAX_RERUNS_PER_PUBLICATION} times for one update and was stopped. It writes a state it also reads, directly or through another effect. Write from an event handler, a method or a mutation, or derive the value with craftComputed.`,
    );
    this.name = 'CraftReactiveCycleError';
    this.effect = effectName;
  }
}

function createEffect(
  fn: () => void | (() => void),
  naming?: ɵEffectNaming,
): () => void {
  let first = true;
  let stopped = false;
  // Created at the first re-run: an effect that never re-runs pays nothing.
  let reruns: EffectReruns | undefined;
  const stop = effect(() => {
    const rerun = !first;
    first = false;
    if (rerun) {
      reruns ??= { publication, count: 0, wrote: false };
      if (reruns.publication !== publication) {
        reruns.publication = publication;
        reruns.count = 0;
        reruns.wrote = false;
      }
      if (++reruns.count > MAX_RERUNS_PER_PUBLICATION && reruns.wrote) {
        // Not thrown: alien-signals would leave the queued effects asleep.
        // Reading nothing, the effect also leaves the graph.
        watcherFailures.push(
          new CraftReactiveCycleError(naming?.ɵeffectName() ?? 'an effect'),
        );
        return;
      }
      flushedRuns++;
    }
    const outer = activeRerun;
    if (rerun) activeRerun = reruns;
    const outerAsked = takeAsked();
    try {
      const cleanup = fn();
      // `fn` left the effect as it found it: the kernel marked this one.
      takeAsked()?.(naming);
      if (cleanup && stopped) {
        // Stopped by its own run: the kernel looked for a cleanup when it
        // stopped the effect, and will not look again.
        untracked(isolateCleanup(cleanup));
        return;
      }
      return cleanup && isolateCleanup(cleanup);
    } catch (error) {
      // The first run belongs to whoever creates the effect. A later one runs
      // in a flush, where a throw leaves the queued effects asleep: a binding
      // that breaks would stop the updates of its siblings.
      if (!rerun) throw error;
      watcherFailures.push(error);
      return undefined;
    } finally {
      asked = outerAsked;
      activeRerun = outer;
      if (rerun) flushedRuns--;
    }
  });
  drainHeldBatchEnds();
  // What the runs owed here throw is raised now, to the creator.
  if (owedRuns.length) raiseWatcherFailures();
  return () => {
    stopped = true;
    stop();
    raiseWatcherFailures();
  };
}

/**
 * A cleanup runs inside the kernel's flush, where a throw abandons every effect
 * still queued and leaves the faulty one unsubscribed. It is held like a body
 * failure, and raised by the write (or `destroy()`) that ran the cleanup.
 */
function isolateCleanup(cleanup: () => void): () => void {
  return () => {
    try {
      cleanup();
    } catch (error) {
      watcherFailures.push(error);
    }
  };
}

let closingBatch = false;
let pendingBatchEnds = 0;

// Alien's endBatch() publishes synchronously at depth zero. A renderer effect
// may itself finish a batch while that queue is being drained: calling
// endBatch() there would recursively drain all the remaining sibling effects.
// Keep those inner batches open until the current drain returns, then balance
// every startBatch(), even if an effect failed. No work crosses an async turn.
function closeCraftBatch(): void {
  pendingBatchEnds++;
  // Held, as inside a drain: the flush that is running goes on with the queue
  // once the effect returns, and the ends are balanced when it is over
  // (`drainHeldBatchEnds`). See `flushedRuns`.
  if (closingBatch || flushedRuns) return;
  drainBatchEnds();
}

/** Balances the batch ends held while effects were running, now that none is. */
function drainHeldBatchEnds(): void {
  if (pendingBatchEnds && !closingBatch && !flushedRuns) drainBatchEnds();
}

function drainBatchEnds(): void {
  closingBatch = true;
  let failed = false;
  let failure: unknown;
  try {
    while (pendingBatchEnds) {
      pendingBatchEnds--;
      try {
        endBatch();
      } catch (error) {
        if (!failed) {
          failed = true;
          failure = error;
        }
      }
    }
  } finally {
    closingBatch = false;
  }
  if (due.length) runDueEffects();
  if (failed) throw failure;
  raiseWatcherFailures();
}

/**
 * Publishes every write made inside `fn` as ONE update: readers and effects run
 * after the last write, never between two of them.
 *
 * Craft effects run synchronously, so two writes that only make sense together
 * — a nonce and the params it tags, a value and the status that describes it —
 * have to say so, or a reader woken by the first one observes the half-written
 * state and acts on it.
 */
export function craftBatch<T>(fn: () => T): T {
  openPublication();
  startBatch();
  batchDepth++;
  try {
    return fn();
  } finally {
    if (--batchDepth === 0) restoreUnchangedBatchWrites();
    closeCraftBatch();
  }
}

export function untracked<T>(fn: () => T): T {
  const previous = setActiveSub();
  try {
    return fn();
  } finally {
    setActiveSub(previous);
  }
}

export function isCraftSignal(value: unknown): value is CraftSignal<unknown> {
  return (
    typeof value === 'function' &&
    (value as Partial<CraftSignal<unknown>>)[CRAFT_SIGNAL] === true
  );
}

// --- Reserves: effects suspended with a view that is kept ------------------
//
// A view taken out of the document but kept (`keepAlive`) holds a reserve.
// Its effects stay subscribed to nothing while the reserve is held, and the
// ones a change reached run again when it is woken. This is written around the
// effect, not in alien-signals: a held effect that is notified runs neither
// its body nor its cleanup, records itself as stale and reads a private wake
// signal. Reading something is what matters: an alien-signals effect that
// reads nothing leaves the graph for good. For the same reason the cleanup is
// kept here: alien-signals would run it before knowing the body is skipped.

type ReservedEffect = {
  /** Creation order, which is the order stale effects run again in. */
  readonly order: number;
  /** Whether it is waiting in `due`. */
  due: boolean;
  /** Its turn: runs the body it put off. */
  run(): void;
};

// The kernel wakes effects in the order they subscribed to a signal. A kept view
// keeps its subscriptions while what guards it (a condition, a list source) may
// drop and take them again, and would then run first, with a value the guard
// excludes. So a reserved effect a change reaches does not run at once: it waits
// here for the flush to be over, and the waiting ones run in creation order,
// which puts a guard before what it guards. Each wait holds one batch end, so
// the path of the other effects and writes is not touched.
// A binary heap on `order`: more arrive while the oldest ones run, and a new one
// may guard those still waiting.
const due: ReservedEffect[] = [];
let runningDue = false;

function putOff(effect: ReservedEffect): void {
  if (effect.due) return;
  effect.due = true;
  let at = due.push(effect) - 1;
  while (at > 0) {
    const up = (at - 1) >> 1;
    if (due[up].order < effect.order) break;
    due[at] = due[up];
    at = up;
  }
  due[at] = effect;
}

function takeOldest(): ReservedEffect | undefined {
  const oldest = due[0];
  const last = due.pop();
  if (last && due.length) {
    let at = 0;
    for (let down = 1; down < due.length; down = 2 * at + 1) {
      if (down + 1 < due.length && due[down + 1].order < due[down].order) {
        down++;
      }
      if (last.order < due[down].order) break;
      due[at] = due[down];
      at = down;
    }
    due[at] = last;
  }
  return oldest;
}

function runDueEffects(): void {
  // An open user batch has published nothing yet: its end comes back here.
  if (runningDue || batchDepth) return;
  runningDue = true;
  try {
    for (let next = takeOldest(); next; next = takeOldest()) {
      next.due = false;
      try {
        next.run();
        drainHeldBatchEnds();
      } catch (error) {
        watcherFailures.push(error);
      }
    }
  } finally {
    runningDue = false;
  }
}

/**
 * One suspendable group of effects, nested like the views that own them: an
 * effect is suspended while its reserve, or any ancestor of it, is held.
 */
export type ɵReserve = {
  readonly parent: ɵReserve | undefined;
  /** Held itself; see `ɵisReserveHeld` for the effective state. */
  held: boolean;
  /** Creation order of the reserve, before that of every effect inside it. */
  readonly order: number;
  /** Effects notified while this was the outermost held reserve above them. */
  readonly stale: Set<ReservedEffect>;
  listeners: Set<() => void> | undefined;
};

let reservedOrder = 0;
// Set while `ɵrunAsReserveHost` waits for the effect it is about.
let hostOrder: number | undefined;
let injectorReserves: WeakMap<object, ɵReserve> | undefined;

/** The reserve what is created now belongs to. */
export function ɵcurrentReserve(): ɵReserve | undefined {
  return activeRerun?.reserve;
}

/** A new reserve, awake, inside the current one. */
export function ɵcreateReserve(): ɵReserve {
  if (!injectorReserves) installInjectorHooks();
  return {
    parent: activeRerun?.reserve,
    held: false,
    order: reservedOrder++,
    stale: new Set(),
    listeners: undefined,
  };
}

/**
 * Runs `fn` with `reserve` as the current one (`undefined`: none): the effects
 * and injectors it creates belong to it.
 */
export function ɵrunInReserve<T>(
  reserve: ɵReserve | undefined,
  fn: () => T,
): T {
  const outer = activeRerun;
  if (outer?.reserve === reserve) return fn();
  const frame: EffectReruns = {
    publication: 0,
    count: 0,
    wrote: false,
    reserve,
  };
  activeRerun = frame;
  try {
    return fn();
  } finally {
    activeRerun = outer;
    // A write made here is still a write of the effect that is running: its
    // cycle is detected from that.
    if (outer && frame.wrote) outer.wrote = true;
  }
}

/**
 * `ɵrunInReserve` for the effect that guards the whole content of `reserve`:
 * the first one `fn` creates runs before the others whenever they wait together,
 * even if it is created again after them (a row whose item changed).
 */
export function ɵrunAsReserveHost<T>(reserve: ɵReserve, fn: () => T): T {
  const outer = hostOrder;
  hostOrder = reserve.order;
  try {
    return ɵrunInReserve(reserve, fn);
  } finally {
    hostOrder = outer;
  }
}

/** The outermost held reserve from `reserve` upwards, if any. */
function holderOf(reserve: ɵReserve): ɵReserve | undefined {
  let holder: ɵReserve | undefined;
  for (
    let current: ɵReserve | undefined = reserve;
    current;
    current = current.parent
  ) {
    if (current.held) holder = current;
  }
  return holder;
}

/** Whether `reserve` is suspended, by itself or by an ancestor. */
export function ɵisReserveHeld(reserve: ɵReserve): boolean {
  return holderOf(reserve) !== undefined;
}

// Live iteration: a listener another one unsubscribes is not called. A throw
// must not leave the others unaware, so it is held like a watcher failure.
function notifyReserve(reserve: ɵReserve): void {
  if (!reserve.listeners) return;
  for (const listener of reserve.listeners) {
    try {
      listener();
    } catch (error) {
      watcherFailures.push(error);
    }
  }
}

/** Suspends the effects of `reserve` and of the reserves inside it. */
export function ɵholdReserve(reserve: ɵReserve): void {
  if (reserve.held) return;
  reserve.held = true;
  notifyReserve(reserve);
  raiseWatcherFailures();
}

/**
 * Releases these reserves together: the effects a change reached while they
 * were held run again, in creation order. An effect another reserve still
 * holds waits for that one. Called from a running effect, they run after it
 * returns (see `craftBatch`).
 */
export function ɵwakeReserves(reserves: readonly ɵReserve[]): void {
  craftBatch(() => {
    for (const reserve of reserves) {
      reserve.held = false;
      for (const effect of reserve.stale) putOff(effect);
      reserve.stale.clear();
    }
    for (const reserve of reserves) notifyReserve(reserve);
  });
}

/**
 * Calls `listener` each time `reserve` becomes suspended or stops being so,
 * whether by itself or by an ancestor. Returns what unsubscribes, which the
 * caller must call: the ancestors would otherwise retain the listener.
 */
export function ɵonReserveChange(
  reserve: ɵReserve,
  listener: (held: boolean) => void,
): () => void {
  let known = ɵisReserveHeld(reserve);
  const check = () => {
    const held = ɵisReserveHeld(reserve);
    if (held === known) return;
    known = held;
    listener(held);
  };
  for (
    let current: ɵReserve | undefined = reserve;
    current;
    current = current.parent
  ) {
    (current.listeners ??= new Set()).add(check);
  }
  return () => {
    for (
      let current: ɵReserve | undefined = reserve;
      current;
      current = current.parent
    ) {
      current.listeners?.delete(check);
    }
  };
}

/**
 * Runs `fn` in `reserve` once it is not suspended: now, or when it is woken.
 * For work that starts outside an effect (a task, a settled promise), which
 * would otherwise run in a kept view. Returns what cancels a pending run.
 */
export function ɵwhenAwake(
  reserve: ɵReserve | undefined,
  fn: () => void,
): () => void {
  if (!reserve || !ɵisReserveHeld(reserve)) {
    ɵrunInReserve(reserve, fn);
    return () => undefined;
  }
  // Only a change is notified, and from held the only one is to awake.
  const cancel = ɵonReserveChange(reserve, () => {
    cancel();
    ɵrunInReserve(reserve, fn);
  });
  return cancel;
}

// A service built for the first time from inside a kept view must not be
// suspended with it: a provider is built in the reserve of the injector that
// keeps the instance, not of whoever asked first.
function installInjectorHooks(): void {
  const reserves = (injectorReserves = new WeakMap<object, ɵReserve>());
  ɵinstallInjectorReserves({
    adopt(injector) {
      const reserve = activeRerun?.reserve;
      if (reserve) reserves.set(injector, reserve);
    },
    instantiate(injector, fn) {
      let reserve: ɵReserve | undefined;
      for (
        let current: ɵReserveInjector | null | undefined = injector;
        current && !reserve;
        current = current.ɵparent
      ) {
        reserve = reserves.get(current);
      }
      return ɵrunInReserve(reserve, fn);
    },
  });
}

function startEffect(
  fn: () => void | (() => void),
  naming?: ɵEffectNaming,
): () => void {
  const reserve = activeRerun?.reserve;
  return reserve === undefined
    ? createEffect(fn, naming)
    : createReservedEffect(reserve, fn, naming, true);
}

function startDataEffect(
  fn: () => void | (() => void),
  naming?: ɵEffectNaming,
): () => void {
  const reserve = activeRerun?.reserve;
  return reserve === undefined
    ? createEffect(fn, naming)
    : createReservedEffect(reserve, fn, naming, false);
}

function createReservedEffect(
  reserve: ɵReserve,
  fn: () => void | (() => void),
  naming: ɵEffectNaming | undefined,
  /** Whether a held reserve suspends it, or only the order applies. */
  suspends: boolean,
): () => void {
  let started = false;
  let stopped = false;
  let turn = false;
  let cleanup: void | (() => void);
  let holder: ɵReserve | undefined;
  let wakes = 0;
  // Created the first time the effect has to wait.
  let wake: ReturnType<typeof signal<number>> | undefined;
  // Read by a run that does nothing else: an alien-signals effect that reads
  // nothing leaves the graph for good.
  const wait = () => (wake ??= signal(0))();
  const reserved: ReservedEffect = {
    order: hostOrder ?? reservedOrder++,
    due: false,
    run() {
      if (stopped) return;
      turn = true;
      wake?.(++wakes);
      turn = false;
    },
  };
  hostOrder = undefined;
  const release = () => {
    const held = cleanup;
    cleanup = undefined;
    if (held) untracked(isolateCleanup(held));
  };
  const stop = createEffect(() => {
    // The first run is always real: only what a change wakes is suspended.
    if (started) {
      holder = suspends ? holderOf(reserve) : undefined;
      if (holder) {
        holder.stale.add(reserved);
        wait();
        return;
      }
      if (!turn) {
        putOff(reserved);
        startBatch();
        pendingBatchEnds++;
        // Not a run of the body: it does not count towards a cycle.
        if (activeRerun) activeRerun.count--;
        wait();
        return;
      }
      turn = false;
      // What this run writes reaches the others once it has returned, never
      // from inside it (see `flushedRuns`).
      startBatch();
      pendingBatchEnds++;
      release();
      if (stopped) return;
    }
    started = true;
    cleanup = ɵrunInReserve(reserve, fn);
  }, naming);
  return () => {
    if (stopped) return;
    stopped = true;
    holder?.stale.delete(reserved);
    try {
      stop();
    } finally {
      release();
      raiseWatcherFailures();
    }
  };
}
