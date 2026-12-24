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
  if (runningWatchers || batchDepth || !watcherFailures.length) return;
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
  const value = (() => {
    const settlement = derived();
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

  const derived = computed<T>((previous) => {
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
      hasComputedValue && equal(previous as T, next) ? (previous as T) : next;
    hasComputedValue = true;
    return result;
  });
  const value = (() => derived()) as CraftWritableSignal<T>;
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
    raiseWatcherFailures();
  };
  value.update = (update) => value.set(update(untracked(() => derived())));
  const branded = brand(value);
  branded.asReadonly = () => craftComputed(() => branded());
  return branded;
}

export function craftWatch(
  fn: () => void | (() => void),
  _options?: CraftWatchOptions,
): { destroy(): void } {
  // alien-signals has no injector ownership. The overload preserves the Task 2
  // call shape; boundary helpers remain responsible for injector teardown.
  // Detach watches from the currently active Alien subscriber so an
  // independently-owned watch is not disposed with a transient parent effect.
  let starting = true;
  let startFailure: { readonly error: unknown } | undefined;
  const destroy = untracked(() =>
    createEffect(() => {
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
    }, _options?.ɵnaming),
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
 * like {@link craftWatch}. Returns what stops it.
 */
export function ɵcraftDetachedEffect(
  fn: () => void,
  naming?: ɵEffectNaming,
): () => void {
  const previous = setActiveSub();
  try {
    return createEffect(fn, naming);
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

/** Re-runs of ONE effect inside one publication before it is called a cycle. */
const MAX_RERUNS_PER_PUBLICATION = 100;
// One outermost write or batch, with every effect it wakes.
let publication = 0;
// Innermost effect re-running now. Only one that writes can close a cycle: a
// mere reader is woken as often as its source is written, which is legitimate.
type EffectReruns = { publication: number; count: number; wrote: boolean };
let activeRerun: EffectReruns | undefined;

/** Counts one more re-run, and says whether it closes a cycle. */
function closesCycle(reruns: EffectReruns): boolean {
  if (reruns.publication !== publication) {
    reruns.publication = publication;
    reruns.count = 0;
    reruns.wrote = false;
  }
  return ++reruns.count > MAX_RERUNS_PER_PUBLICATION && reruns.wrote;
}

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
  // Created at the first re-run: an effect that never re-runs pays nothing.
  let reruns: EffectReruns | undefined;
  const stop = effect(() => {
    const rerun = !first;
    first = false;
    if (rerun) {
      reruns ??= { publication, count: 0, wrote: false };
      if (closesCycle(reruns)) {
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
    try {
      return fn();
    } finally {
      activeRerun = outer;
      if (rerun) flushedRuns--;
    }
  });
  drainHeldBatchEnds();
  return stop;
}

// --- Owned effects and input slots -------------------------------------------
//
// An owned effect belongs to whoever created it, and only holds a kernel node
// while the kernel has something to tell it: a run that read no signal and no
// computed releases the node. What can still change such an effect is a slot it
// read, and the slot wakes it.
//
// Every wake goes through one queue, in the order the effects first read the
// slot, whether they hold a node or not: a parent is woken before the children
// it created. An effect that holds a node is re-run by the kernel, through a
// signal of its own, so that a slot and a signal written together re-run it
// once.

type KernelNode = { readonly depsTail: unknown; readonly deps: unknown };
type KernelSignal = { (): number; (value: number): void };

/** One slot read by one effect, as of the run that read it last. */
type SlotLink = {
  readonly slots: ɵCraftInputSlots;
  readonly index: number;
  readonly effect: ɵCraftOwnedEffect;
  run: number;
};

// The owned effect whose body is running.
let activeOwned: ɵCraftOwnedEffect | undefined;

export class ɵCraftOwnedEffect implements ɵEffectNaming {
  private body: (() => void) | undefined = undefined;
  // Runs started so far: what tells a wake it is out of date.
  private run = 0;
  private node: KernelNode | undefined = undefined;
  private stop: (() => void) | undefined = undefined;
  private links: SlotLink[] | undefined = undefined;
  private reruns: EffectReruns | undefined = undefined;
  private poke: KernelSignal | undefined = undefined;
  private running = false;
  // Woken while running: queued again once the run is over.
  private again = false;
  // The run in progress was asked for by a slot: its failure is held for the
  // writer, so that the effects queued behind it still run.
  private woken = false;
  protected ɵdestroyed = false;

  ɵeffectName(): string {
    return 'an effect';
  }

  /** Runs `body` now, then after each change of what it reads. */
  ɵstart(body: () => void): void {
    this.body = body;
    this.attach();
  }

  destroy(): void {
    if (this.ɵdestroyed) return;
    this.ɵdestroyed = true;
    this.dropLinks();
    this.release();
  }

  /** Notes that the run in progress read a slot. */
  ɵread(slots: ɵCraftInputSlots, index: number): boolean {
    if (getActiveSub() !== (this.node as unknown)) return false;
    if (this.ɵdestroyed) return true;
    const links = (this.links ??= []);
    for (const link of links) {
      if (link.slots === slots && link.index === index) {
        link.run = this.run;
        return true;
      }
    }
    const link: SlotLink = { slots, index, effect: this, run: this.run };
    links.push(link);
    slots.ɵsubscribe(link);
    return true;
  }

  /** Queues the effect for a write to a slot read by its latest run. */
  ɵwake(link: SlotLink): void {
    if (link.run !== this.run) return;
    if (this.running) this.again = true;
    else enqueueWake(this, this.run);
  }

  /** Runs a queued wake, unless the effect has run since it was asked for. */
  ɵflush(run: number): void {
    if (this.ɵdestroyed || this.run !== run) return;
    this.woken = true;
    if (this.stop === undefined) {
      this.attach();
      return;
    }
    this.poke!(++tick);
    // A batch the re-run ended is balanced now that it has returned.
    drainHeldBatchEnds();
    this.requeue();
  }

  /** Whether the latest poke has not been answered by the kernel yet. */
  ɵawaits(run: number): boolean {
    return !this.ɵdestroyed && this.run === run;
  }

  /** Runs the body in a new kernel node, kept only if it has dependencies. */
  private attach(): void {
    let first = true;
    let failure: { readonly error: unknown } | undefined;
    let node: KernelNode | undefined;
    const previous = setActiveSub();
    let stop: () => void;
    try {
      stop = effect(() => {
        node ??= getActiveSub() as unknown as KernelNode;
        const initial = first;
        first = false;
        try {
          this.execute(node);
        } catch (error) {
          // Thrown out of `effect()`, the node would have no way to stop.
          if (!initial) throw error;
          failure = { error };
        }
      });
    } finally {
      setActiveSub(previous);
    }
    if (failure) {
      stop();
      this.destroy();
      drainHeldBatchEnds();
      throw failure.error;
    }
    if (this.ɵdestroyed || node!.deps === undefined) stop();
    else this.stop = stop;
    this.requeue();
    drainHeldBatchEnds();
    // A wake run at once has no writer left to raise its failure to.
    if (!flushedRuns) raiseWatcherFailures();
  }

  private execute(node: KernelNode): void {
    const rerun = this.run > 0;
    if (rerun) {
      const reruns = (this.reruns ??= { publication, count: 0, wrote: false });
      if (closesCycle(reruns)) {
        // Not thrown, as in `createEffect`. The effect leaves the graph.
        watcherFailures.push(new CraftReactiveCycleError(this.ɵeffectName()));
        this.again = false;
        this.woken = false;
        this.run++;
        this.dropLinks();
        this.release();
        return;
      }
      flushedRuns++;
    }
    const woken = this.woken;
    this.woken = false;
    this.again = false;
    this.run++;
    this.running = true;
    this.node = node;
    const outerOwned = activeOwned;
    const outerRerun = activeRerun;
    // Read back by the slots the body reads.
    // oxlint-disable-next-line typescript/no-this-alias
    activeOwned = this;
    if (rerun) activeRerun = this.reruns;
    try {
      this.body!();
    } catch (error) {
      if (!woken) throw error;
      watcherFailures.push(error);
    } finally {
      activeOwned = outerOwned;
      activeRerun = outerRerun;
      if (rerun) flushedRuns--;
      this.running = false;
      this.settle(node);
    }
  }

  /** Once the body has run: what this run no longer reads, and the node. */
  private settle(node: KernelNode): void {
    if (this.ɵdestroyed) return;
    this.dropLinks(this.run);
    if (node.depsTail === undefined) {
      this.release();
    } else if (this.links?.length) {
      this.poke ??= signal(tick) as KernelSignal;
      this.poke();
    }
  }

  private requeue(): void {
    if (!this.again || this.running || this.ɵdestroyed) return;
    this.again = false;
    enqueueWake(this, this.run);
    scheduleWakes();
  }

  private release(): void {
    const stop = this.stop;
    this.stop = undefined;
    stop?.();
  }

  /** Forgets the slots not read by `run`, or all of them. */
  private dropLinks(run?: number): void {
    const links = this.links;
    if (links === undefined) return;
    let kept = 0;
    for (const link of links) {
      if (link.run === run) links[kept++] = link;
      else link.slots.ɵunsubscribe(link);
    }
    links.length = kept;
  }
}

// Wakes asked for and not run yet: the effect, and the run it was in.
const wakes: ({ effect: ɵCraftOwnedEffect; run: number } | undefined)[] = [];
let nextWake = 0;
let drainingWakes = false;
// Two kernel effects take turns. When the kernel holds a poked effect back,
// the drain hands over to the other one, which the kernel runs after it.
let drains: KernelSignal[] | undefined;
let currentDrain = 0;
// Every write to a kernel signal of this section carries a new value.
let tick = 0;

function createDrain(): KernelSignal {
  const wake = signal(tick) as KernelSignal;
  const previous = setActiveSub();
  try {
    effect(() => {
      wake();
      drainWakes();
    });
  } finally {
    setActiveSub(previous);
  }
  return wake;
}

function enqueueWake(effectToWake: ɵCraftOwnedEffect, run: number): void {
  // Created while the queue is still empty: a kernel effect runs at once.
  drains ??= [createDrain(), createDrain()];
  wakes.push({ effect: effectToWake, run });
}

function scheduleWakes(): void {
  if (!drainingWakes && nextWake < wakes.length) drains![currentDrain](++tick);
}

function drainWakes(): void {
  if (drainingWakes) return;
  drainingWakes = true;
  let handOver = false;
  const previous = setActiveSub();
  runningWatchers++;
  try {
    while (nextWake < wakes.length) {
      const { effect: woken, run } = wakes[nextWake]!;
      wakes[nextWake++] = undefined;
      woken.ɵflush(run);
      if (woken.ɵawaits(run) && nextWake < wakes.length) {
        handOver = true;
        break;
      }
    }
  } finally {
    runningWatchers--;
    setActiveSub(previous);
    drainingWakes = false;
    if (nextWake >= wakes.length) {
      wakes.length = 0;
      nextWake = 0;
    }
  }
  if (handOver) {
    currentDrain = 1 - currentDrain;
    scheduleWakes();
  }
}

/**
 * The values a renderer hands to one component, by position. Reading a slot
 * from an owned effect costs no kernel node; any other subscriber (a computed,
 * a watcher) gets a cell, created once, and follows it like a signal.
 *
 * Writes compare with `Object.is` and join the ambient `craftBatch`.
 */
export class ɵCraftInputSlots {
  private readonly values: unknown[];
  private readers: (Set<SlotLink> | undefined)[] | undefined = undefined;
  private cells: (ɵCraftPrivateCell<unknown> | undefined)[] | undefined =
    undefined;

  constructor(values: unknown[]) {
    this.values = values;
  }

  readSlot(index: number): unknown {
    if (getActiveSub() !== undefined && !activeOwned?.ɵread(this, index)) {
      return ((this.cells ??= [])[index] ??= ɵcraftPrivateCell(
        this.values[index],
      ))();
    }
    return this.values[index];
  }

  /** Reads without subscribing. */
  peekSlot(index: number): unknown {
    return this.values[index];
  }

  /**
   * `handedDown` is for a value a renderer passes from parent to child: it is
   * not a write of the running effect, so it does not take part in the cycle
   * count.
   */
  writeSlot(index: number, value: unknown, handedDown?: boolean): void {
    if (Object.is(this.values[index], value)) return;
    this.values[index] = value;
    if (activeRerun && !handedDown) activeRerun.wrote = true;
    openPublication();
    const cell = this.cells?.[index];
    if (cell === undefined) {
      this.wakeReaders(index);
    } else {
      // The owned effects first: a parent is among them more often than not.
      craftBatch(() => {
        this.wakeReaders(index);
        cell.set(value);
      });
    }
    drainHeldBatchEnds();
    raiseWatcherFailures();
  }

  ɵsubscribe(link: SlotLink): void {
    const readers = (this.readers ??= []);
    (readers[link.index] ??= new Set()).add(link);
  }

  ɵunsubscribe(link: SlotLink): void {
    this.readers?.[link.index]?.delete(link);
  }

  private wakeReaders(index: number): void {
    const readers = this.readers?.[index];
    if (!readers?.size) return;
    for (const link of readers) link.effect.ɵwake(link);
    scheduleWakes();
  }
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
