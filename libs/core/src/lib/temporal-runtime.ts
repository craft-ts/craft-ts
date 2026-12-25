import { runCraftCleanups } from './lifecycle';
import {
  DestroyRef,
  inject,
  CraftToken,
  type Provider,
} from './host/craft-compat';

export const TEMPORAL_AWAIT_REQUEST_MARKER = Symbol(
  'temporal-await-request-marker',
);

export type TemporalTaskKind = 'sleep' | 'timeout' | 'schedule' | (string & {});

export type TemporalTaskStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'cancelled';

export type TemporalTaskSnapshot = Readonly<{
  id: number;
  kind: TemporalTaskKind;
  dueAt: number;
  owner?: string;
  status: TemporalTaskStatus;
}>;

export type TemporalScheduleOptions = Readonly<{
  kind?: TemporalTaskKind;
  owner?: string;
  destroyRef?: DestroyRef;
  signal?: AbortSignal;
}>;

export type TemporalTaskHandle = Readonly<{
  id: number;
  cancel(): boolean;
  snapshot(): TemporalTaskSnapshot;
}>;

export interface CraftTemporalRuntime {
  /** Monotonic time used for durations and deadlines. */
  now(): number;

  /** Civil time, kept separate from the monotonic duration clock. */
  dateNow(): number;

  schedule(
    callback: () => void,
    delayMs: number,
    options?: TemporalScheduleOptions,
  ): TemporalTaskHandle;

  sleep(delayMs: number, options?: TemporalScheduleOptions): Promise<void>;

  pendingTasks(owner?: string): readonly TemporalTaskSnapshot[];

  cancelAll(owner?: string): void;
}

export interface RuntimeTemporalAwaitRequest {
  readonly [TEMPORAL_AWAIT_REQUEST_MARKER]: true;
  readonly kind: 'sleep' | 'promise';
  readonly delayMs: number;
  readonly owner?: string;
  readonly signal?: AbortSignal;
}

export function createTemporalSleepRequest(
  delayMs: number,
  owner?: string,
  signal?: AbortSignal,
): RuntimeTemporalAwaitRequest {
  assertDelay(delayMs);
  return {
    [TEMPORAL_AWAIT_REQUEST_MARKER]: true,
    kind: 'sleep',
    delayMs,
    ...(owner === undefined ? {} : { owner }),
    ...(signal === undefined ? {} : { signal }),
  };
}

export function isTemporalAwaitRequest(
  value: unknown,
): value is RuntimeTemporalAwaitRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    TEMPORAL_AWAIT_REQUEST_MARKER in value
  );
}

/**
 * Suspends an async Craft program for `delayMs`.
 *
 * This is intentionally a generator rather than a Promise factory. The
 * program driver can then replace the runtime clock in tests and can attach
 * the request to the lifetime of the injector that owns the program.
 */
export function craftSleep(
  delayMs: number,
  options: Readonly<{ owner?: string; signal?: AbortSignal }> = {},
): Generator<RuntimeTemporalAwaitRequest, void, unknown> {
  return (function* () {
    yield createTemporalSleepRequest(delayMs, options.owner, options.signal);
  })();
}

export type CraftTemporalScheduleContext = Readonly<{
  /** One-based number of the next retry/repeat attempt. */
  attempt: number;
  elapsedMs: number;
  input?: unknown;
  error?: unknown;
}>;

export type CraftTemporalScheduleDecision =
  | Readonly<{ done: true }>
  | Readonly<{ done: false; delayMs: number }>;

export interface CraftTemporalSchedule {
  next(context: CraftTemporalScheduleContext): CraftTemporalScheduleDecision;
}

export function fixedTemporalSchedule(
  delayMs: number,
  options: Readonly<{ maxAttempts?: number }> = {},
): CraftTemporalSchedule {
  assertDelay(delayMs);
  const maxAttempts = normalizeMaxAttempts(options.maxAttempts);
  return {
    next: ({ attempt }) =>
      attempt > maxAttempts ? { done: true } : { done: false, delayMs },
  };
}

export function exponentialTemporalSchedule(
  delayMs: number,
  options: Readonly<{
    factor?: number;
    maxAttempts?: number;
    maxDelayMs?: number;
  }> = {},
): CraftTemporalSchedule {
  assertDelay(delayMs);
  const factor = options.factor ?? 2;
  if (!Number.isFinite(factor) || factor < 1) {
    throw new RangeError(
      'Temporal schedule factor must be finite and at least 1.',
    );
  }
  const maxAttempts = normalizeMaxAttempts(options.maxAttempts);
  const maxDelayMs = options.maxDelayMs ?? Number.POSITIVE_INFINITY;
  if (maxDelayMs !== Number.POSITIVE_INFINITY) assertDelay(maxDelayMs);

  return {
    next: ({ attempt }) => {
      if (attempt > maxAttempts) return { done: true };
      return {
        done: false,
        delayMs: Math.min(
          maxDelayMs,
          delayMs * factor ** Math.max(0, attempt - 1),
        ),
      };
    },
  };
}

export function sequenceTemporalSchedule(
  delays: readonly number[],
): CraftTemporalSchedule {
  for (const delay of delays) assertDelay(delay);
  return {
    next: ({ attempt }) => {
      const delayMs = delays[attempt - 1];
      return delayMs === undefined ? { done: true } : { done: false, delayMs };
    },
  };
}

function normalizeMaxAttempts(value: number | undefined): number {
  const maxAttempts = value ?? Number.POSITIVE_INFINITY;
  if (
    maxAttempts !== Number.POSITIVE_INFINITY &&
    (!Number.isInteger(maxAttempts) || maxAttempts < 0)
  ) {
    throw new RangeError(
      'Temporal schedule maxAttempts must be a non-negative integer.',
    );
  }
  return maxAttempts;
}

// This optional runtime must be available while the generator runtime starts.
// A host injection token keeps it separate from Craft's generator-based services.
export const CRAFT_TEMPORAL_RUNTIME = new CraftToken<CraftTemporalRuntime>(
  'CRAFT_TEMPORAL_RUNTIME',
  {
    providedIn: 'root',
    factory: () => new RealCraftTemporalRuntime(),
  },
);

export function provideCraftTemporalRuntime(
  runtime: CraftTemporalRuntime,
): Provider {
  return { provide: CRAFT_TEMPORAL_RUNTIME, useValue: runtime };
}

// It resolves synchronously and suspends nothing: `never`, so a craftService
// yielding it keeps a readable exposed API.
function* resolveCraftTemporalRuntime(): Generator<
  never,
  CraftTemporalRuntime,
  unknown
> {
  return ɵinjectCraftTemporalRuntime();
}

/** Resolves the clock or samples one of its values at the call site. */
export const CraftTemporalRuntime = Object.assign(resolveCraftTemporalRuntime, {
  *dateNow(): Generator<never, number, unknown> {
    return (yield* resolveCraftTemporalRuntime()).dateNow();
  },
  *now(): Generator<never, number, unknown> {
    return (yield* resolveCraftTemporalRuntime()).now();
  },
});

export const ɵinjectCraftTemporalRuntime = (): CraftTemporalRuntime => {
  if (activeTemporalRuntimeOverride) return activeTemporalRuntimeOverride;
  try {
    return (
      inject(CRAFT_TEMPORAL_RUNTIME, { optional: true }) ??
      new RealCraftTemporalRuntime()
    );
  } catch {
    return new RealCraftTemporalRuntime();
  }
};

let activeTemporalRuntimeOverride: CraftTemporalRuntime | undefined;
const temporalRuntimeOverrideListeners = new Set<
  (runtime: CraftTemporalRuntime | undefined) => void
>();

export function ɵonCraftTemporalRuntimeOverride(
  listener: (runtime: CraftTemporalRuntime | undefined) => void,
): () => void {
  temporalRuntimeOverrideListeners.add(listener);
  return () => temporalRuntimeOverrideListeners.delete(listener);
}

function notifyTemporalRuntimeOverride(): void {
  for (const listener of temporalRuntimeOverrideListeners) {
    listener(activeTemporalRuntimeOverride);
  }
}

/** Temporarily supplies Craft's clock to newly resolved runtime consumers. */
export function activateCraftTemporalRuntime(
  runtime: CraftTemporalRuntime,
): () => void {
  const previous = activeTemporalRuntimeOverride;
  activeTemporalRuntimeOverride = runtime;
  notifyTemporalRuntimeOverride();
  return () => {
    if (activeTemporalRuntimeOverride === runtime) {
      activeTemporalRuntimeOverride = previous;
      notifyTemporalRuntimeOverride();
    }
  };
}

/**
 * An ambient value a scheduled callback runs with: the one in place when it
 * was scheduled, not the one in place when it fires. A callback runs later,
 * after other flows have started (a click, a navigation); it belongs to the
 * flow that scheduled it. A carrier captures its value at `schedule` and puts
 * it back around the callback.
 */
export interface ɵTemporalContextCarrier<T> {
  capture(): T;
  /** The value outside every flow: where something that outlives them starts. */
  outside(): T;
  run(captured: T, callback: () => void): void;
}

const temporalContextCarriers = new Set<ɵTemporalContextCarrier<unknown>>();

export function ɵcarryAcrossTemporalTasks<T>(
  carrier: ɵTemporalContextCarrier<T>,
): () => void {
  const entry = carrier as ɵTemporalContextCarrier<unknown>;
  temporalContextCarriers.add(entry);
  return () => temporalContextCarriers.delete(entry);
}

function withScheduledContext(callback: () => void): () => void {
  if (temporalContextCarriers.size === 0) return callback;
  return [...temporalContextCarriers]
    .map((carrier) => [carrier, carrier.capture()] as const)
    .reduceRight<() => void>(
      (next, [carrier, captured]) =>
        () =>
          carrier.run(captured, next),
      callback,
    );
}

/**
 * Runs `callback` outside every flow. Something that outlives the flow it
 * happens to start in — a global service built the first time a click
 * needs it — does not belong to that flow: a countdown it starts would
 * otherwise be the click's for as long as the app runs.
 */
export function ɵrunOutsideScheduledContext<R>(callback: () => R): R {
  if (temporalContextCarriers.size === 0) return callback();
  let result: { value: R } | undefined;
  [...temporalContextCarriers].reduceRight<() => void>(
    (next, carrier) => () => carrier.run(carrier.outside(), next),
    () => {
      result = { value: callback() };
    },
  )();
  return (result as { value: R }).value;
}

export class CraftTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`Craft operation timed out after ${timeoutMs}ms.`);
    this.name = 'CraftTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

/** Races an operation against the injected (or explicitly supplied) clock. */
export function withCraftTimeout<T>(
  operation: PromiseLike<T>,
  timeoutMs: number,
  options: Readonly<{
    runtime?: CraftTemporalRuntime;
    owner?: string;
    destroyRef?: DestroyRef;
  }> = {},
): Promise<T> {
  assertDelay(timeoutMs);
  const runtime =
    options.runtime ??
    tryInjectTemporalRuntime() ??
    new RealCraftTemporalRuntime();

  return new Promise<T>((resolve, reject) => {
    const timeout = runtime.schedule(
      () => reject(new CraftTimeoutError(timeoutMs)),
      timeoutMs,
      {
        kind: 'timeout',
        owner: options.owner,
        destroyRef: options.destroyRef,
      },
    );

    Promise.resolve(operation).then(
      (value) => {
        timeout.cancel();
        resolve(value);
      },
      (error: unknown) => {
        timeout.cancel();
        reject(error);
      },
    );
  });
}

function tryInjectTemporalRuntime(): CraftTemporalRuntime | undefined {
  try {
    return inject(CRAFT_TEMPORAL_RUNTIME, { optional: true }) ?? undefined;
  } catch {
    return undefined;
  }
}

class TemporalTask implements TemporalTaskHandle {
  private _status: TemporalTaskStatus = 'pending';
  private readonly cancelListeners = new Set<() => void>();
  readonly id: number;
  private dueAt: number;
  private readonly kind: TemporalTaskKind;
  private readonly owner: string | undefined;
  readonly callback: () => void;
  private readonly onCancel: () => void;
  private readonly onComplete: () => void;

  constructor(
    id: number,
    dueAt: number,
    kind: TemporalTaskKind,
    owner: string | undefined,
    callback: () => void,
    onCancel: () => void,
    onComplete: () => void,
  ) {
    this.id = id;
    this.dueAt = dueAt;
    this.kind = kind;
    this.owner = owner;
    this.callback = callback;
    this.onCancel = onCancel;
    this.onComplete = onComplete;
  }

  /** Moves the deadline with its clock: the remaining delay is unchanged. */
  shiftBy(milliseconds: number): void {
    this.dueAt += milliseconds;
  }

  cancel(): boolean {
    if (this._status === 'completed' || this._status === 'cancelled') {
      return false;
    }

    this._status = 'cancelled';
    const listeners = [...this.cancelListeners];
    this.cancelListeners.clear();
    runCraftCleanups([this.onCancel, ...listeners]);
    return true;
  }

  onCancelled(listener: () => void): void {
    if (this._status === 'cancelled') {
      listener();
      return;
    }
    this.cancelListeners.add(listener);
  }

  snapshot(): TemporalTaskSnapshot {
    return {
      id: this.id,
      kind: this.kind,
      dueAt: this.dueAt,
      ...(this.owner === undefined ? {} : { owner: this.owner }),
      status: this._status,
    };
  }

  markRunning(): boolean {
    if (this._status !== 'pending') return false;
    this._status = 'running';
    return true;
  }

  markCompleted(): void {
    if (this._status === 'running') {
      this._status = 'completed';
      this.onComplete();
    }
  }
}

type TrackedTask = TemporalTask;

abstract class BaseCraftTemporalRuntime implements CraftTemporalRuntime {
  protected readonly tasks = new Map<number, TrackedTask>();
  private nextId = 1;

  abstract now(): number;

  dateNow(): number {
    return Date.now();
  }

  protected createTask(
    callback: () => void,
    delayMs: number,
    options: TemporalScheduleOptions,
  ): TrackedTask {
    assertDelay(delayMs);
    const id = this.nextId++;
    const destroyRef = options.destroyRef;
    const signal = options.signal;
    let removeAbortListener: () => void = () => undefined;

    const task = new TemporalTask(
      id,
      this.now() + delayMs,
      options.kind ?? 'schedule',
      options.owner,
      withScheduledContext(callback),
      () => {
        removeAbortListener();
        this.tasks.delete(id);
      },
      () => removeAbortListener(),
    );

    this.tasks.set(id, task);

    if (signal) {
      const abort = () => task.cancel();
      signal.addEventListener('abort', abort, { once: true });
      removeAbortListener = () => signal.removeEventListener('abort', abort);
      if (signal.aborted) task.cancel();
    }

    destroyRef?.onDestroy(() => task.cancel());
    return task;
  }

  schedule(
    callback: () => void,
    delayMs: number,
    options: TemporalScheduleOptions = {},
  ): TemporalTaskHandle {
    return this.createTask(callback, delayMs, options);
  }

  sleep(delayMs: number, options: TemporalScheduleOptions = {}): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const { destroyRef, ...scheduleOptions } = options;
      const task = this.schedule(
        () => {
          if (settled) return;
          settled = true;
          resolve();
        },
        delayMs,
        { ...scheduleOptions, kind: options.kind ?? 'sleep' },
      );

      if (task instanceof TemporalTask) {
        task.onCancelled(() => {
          if (!settled) {
            settled = true;
            reject(new TemporalCancelledError());
          }
        });
      }

      destroyRef?.onDestroy(() => {
        task.cancel();
      });
    });
  }

  pendingTasks(owner?: string): readonly TemporalTaskSnapshot[] {
    return [...this.tasks.values()]
      .filter(
        (task) =>
          task.snapshot().status === 'pending' &&
          (owner === undefined || task.snapshot().owner === owner),
      )
      .sort(compareTasks)
      .map((task) => task.snapshot());
  }

  cancelAll(owner?: string): void {
    runCraftCleanups(
      [...this.tasks.values()]
        .filter(
          (task) => owner === undefined || task.snapshot().owner === owner,
        )
        .map((task) => () => {
          task.cancel();
        }),
    );
  }

  protected takeNextDueTask(limit: number): TrackedTask | undefined {
    return [...this.tasks.values()]
      .filter(
        (task) =>
          task.snapshot().status === 'pending' &&
          task.snapshot().dueAt <= limit,
      )
      .sort(compareTasks)[0];
  }

  protected runTask(task: TrackedTask): void {
    if (!task.markRunning()) return;
    try {
      task.callback();
    } finally {
      task.markCompleted();
      this.tasks.delete(task.id);
    }
  }
}

/** Runtime adapter backed by the host's native timer APIs. */
export class RealCraftTemporalRuntime extends BaseCraftTemporalRuntime {
  private readonly nativeTimers = new Map<
    number,
    ReturnType<typeof setTimeout>
  >();

  now(): number {
    if (
      activeTemporalRuntimeOverride &&
      activeTemporalRuntimeOverride !== this
    ) {
      return activeTemporalRuntimeOverride.now();
    }
    return typeof globalThis.performance?.now === 'function'
      ? globalThis.performance.now()
      : Date.now();
  }

  override dateNow(): number {
    return activeTemporalRuntimeOverride &&
      activeTemporalRuntimeOverride !== this
      ? activeTemporalRuntimeOverride.dateNow()
      : Date.now();
  }

  override schedule(
    callback: () => void,
    delayMs: number,
    options: TemporalScheduleOptions = {},
  ): TemporalTaskHandle {
    if (
      activeTemporalRuntimeOverride &&
      activeTemporalRuntimeOverride !== this
    ) {
      return activeTemporalRuntimeOverride.schedule(callback, delayMs, options);
    }
    const task = super.schedule(callback, delayMs, options) as TemporalTask;
    if (task.snapshot().status === 'cancelled') return task;
    const nativeTimer = setTimeout(() => {
      this.nativeTimers.delete(task.id);
      this.runTask(task as TrackedTask);
    }, delayMs);
    this.nativeTimers.set(task.id, nativeTimer);

    const cancel = task.cancel.bind(task);
    task.cancel = () => {
      try {
        return cancel();
      } finally {
        if (task.snapshot().status === 'cancelled') {
          const timer = this.nativeTimers.get(task.id);
          if (timer !== undefined) clearTimeout(timer);
          this.nativeTimers.delete(task.id);
        }
      }
    };
    return task;
  }

  override sleep(
    delayMs: number,
    options: TemporalScheduleOptions = {},
  ): Promise<void> {
    return activeTemporalRuntimeOverride &&
      activeTemporalRuntimeOverride !== this
      ? activeTemporalRuntimeOverride.sleep(delayMs, options)
      : super.sleep(delayMs, options);
  }

  override pendingTasks(owner?: string): readonly TemporalTaskSnapshot[] {
    return activeTemporalRuntimeOverride &&
      activeTemporalRuntimeOverride !== this
      ? activeTemporalRuntimeOverride.pendingTasks(owner)
      : super.pendingTasks(owner);
  }

  override cancelAll(owner?: string): void {
    if (
      activeTemporalRuntimeOverride &&
      activeTemporalRuntimeOverride !== this
    ) {
      activeTemporalRuntimeOverride.cancelAll(owner);
      return;
    }
    super.cancelAll(owner);
  }
}

/** Real-time clock that can freeze pending work during resume decisions. */
export class SuspendableCraftTemporalRuntime extends BaseCraftTemporalRuntime {
  private readonly nativeTimers = new Map<
    number,
    ReturnType<typeof setTimeout>
  >();
  private readonly resumeTasks = new Map<
    number,
    {
      readonly owner?: string;
      readonly kind: string;
      readonly delayMs: number;
      scheduled: boolean;
    }
  >();
  private pausedAt?: number;
  private pausedDateAt?: number;
  private pausedDuration = 0;
  private pausedDateDuration = 0;
  private dateOffset = 0;

  now(): number {
    const raw = this.pausedAt ?? nativeMonotonicNow();
    return raw - this.pausedDuration;
  }

  override dateNow(): number {
    const raw = this.pausedDateAt ?? Date.now();
    return raw - this.pausedDateDuration + this.dateOffset;
  }

  pause(): boolean {
    if (this.pausedAt !== undefined) return false;
    this.pausedAt = nativeMonotonicNow();
    this.pausedDateAt = Date.now();
    for (const timer of this.nativeTimers.values()) clearTimeout(timer);
    this.nativeTimers.clear();
    return true;
  }

  resume(): boolean {
    if (this.pausedAt === undefined || this.pausedDateAt === undefined)
      return false;
    this.pausedDuration += nativeMonotonicNow() - this.pausedAt;
    this.pausedDateDuration += Date.now() - this.pausedDateAt;
    this.pausedAt = undefined;
    this.pausedDateAt = undefined;
    for (const task of this.tasks.values()) this.arm(task);
    return true;
  }

  setDateNowOffset(offsetMs: number): void {
    assertFiniteTime(offsetMs, 'offsetMs');
    this.dateOffset = offsetMs;
  }

  /** Rebase recorded pending sleeps onto their matching startup causes. */
  restorePendingTasks(
    tasks: readonly Readonly<{ kind: string; dueAt: number; owner?: string }>[],
    recordedNow: number,
  ): void {
    this.resumeTasks.clear();
    tasks.forEach((task, index) => {
      this.resumeTasks.set(index, {
        ...(task.owner === undefined ? {} : { owner: task.owner }),
        kind: task.kind,
        delayMs: Math.max(0, task.dueAt - recordedNow),
        scheduled: false,
      });
    });
  }

  /** Whether startup recreated the recorded task at its matching owner. */
  restoredTaskWasScheduled(index: number): boolean {
    return this.resumeTasks.get(index)?.scheduled ?? false;
  }

  clearRestoredTaskTracking(): void {
    this.resumeTasks.clear();
  }

  override schedule(
    callback: () => void,
    delayMs: number,
    options: TemporalScheduleOptions = {},
  ): TemporalTaskHandle {
    const restored = [...this.resumeTasks.entries()].find(
      ([, candidate]) =>
        !candidate.scheduled &&
        candidate.owner !== undefined &&
        candidate.owner === options.owner &&
        candidate.kind === (options.kind ?? 'schedule'),
    );
    const effectiveDelay = restored?.[1].delayMs ?? delayMs;
    if (restored) restored[1].scheduled = true;
    const task = super.schedule(
      callback,
      effectiveDelay,
      options,
    ) as TemporalTask;
    if (task.snapshot().status !== 'cancelled') this.arm(task);
    const cancel = task.cancel.bind(task);
    task.cancel = () => {
      const cancelled = cancel();
      if (cancelled) {
        const timer = this.nativeTimers.get(task.id);
        if (timer !== undefined) clearTimeout(timer);
        this.nativeTimers.delete(task.id);
      }
      return cancelled;
    };
    return task;
  }

  override cancelAll(owner?: string): void {
    super.cancelAll(owner);
  }

  private arm(task: TrackedTask): void {
    if (this.pausedAt !== undefined || task.snapshot().status !== 'pending')
      return;
    const delay = Math.max(0, task.snapshot().dueAt - this.now());
    const timer = setTimeout(() => {
      this.nativeTimers.delete(task.id);
      this.runTask(task);
    }, delay);
    this.nativeTimers.set(task.id, timer);
  }
}

function nativeMonotonicNow(): number {
  return typeof globalThis.performance?.now === 'function'
    ? globalThis.performance.now()
    : Date.now();
}

// Keeps the rebase of a virtual clock out of its public members.
const REBASE_VIRTUAL_TIME = Symbol('rebase-virtual-time');

/**
 * Deterministic adapter for tests. It never waits for wall-clock time.
 * Equal deadlines are executed in creation order.
 */
export class VirtualCraftTemporalRuntime extends BaseCraftTemporalRuntime {
  private currentTime: number;
  /** What `dateNow()` adds to the virtual time: civil time at `initialTime` minus `initialTime`. */
  private civilOffset: number;

  /**
   * `dateOrigin` is the civil time (epoch milliseconds) at `initialTime`: a
   * replay starts its virtual clock at the recording's elapsed time, and its
   * `dateNow()` must still read the hour of the recording, not 1970. Without
   * it, civil time is the virtual time itself.
   */
  constructor(
    initialTime = 0,
    options: Readonly<{ dateOrigin?: number }> = {},
  ) {
    super();
    assertFiniteTime(initialTime, 'initialTime');
    if (options.dateOrigin !== undefined)
      assertFiniteTime(options.dateOrigin, 'dateOrigin');
    this.currentTime = initialTime;
    this.civilOffset =
      options.dateOrigin === undefined ? 0 : options.dateOrigin - initialTime;
  }

  now(): number {
    return this.currentTime;
  }

  override dateNow(): number {
    return this.currentTime + this.civilOffset;
  }

  [REBASE_VIRTUAL_TIME](instant: number, dateOrigin?: number): void {
    assertFiniteTime(instant, 'instant');
    if (dateOrigin !== undefined) assertFiniteTime(dateOrigin, 'dateOrigin');
    const shift = instant - this.currentTime;
    for (const task of this.tasks.values()) task.shiftBy(shift);
    this.currentTime = instant;
    this.civilOffset = dateOrigin === undefined ? 0 : dateOrigin - instant;
  }

  async advanceBy(milliseconds: number): Promise<void> {
    assertDelay(milliseconds);
    await this.advanceTo(this.currentTime + milliseconds);
  }

  async advanceTo(time: number): Promise<void> {
    assertFiniteTime(time, 'time');
    if (time < this.currentTime) {
      throw new RangeError('Virtual time cannot move backwards.');
    }

    for (;;) {
      const task = this.takeNextDueTask(time);
      if (!task) break;
      this.currentTime = task.snapshot().dueAt;
      this.runTask(task);
      await Promise.resolve();
    }

    this.currentTime = time;
    await Promise.resolve();
  }

  async advanceToNextTask(): Promise<boolean> {
    const next = this.pendingTasks()[0];
    if (!next) return false;
    await this.advanceTo(next.dueAt);
    return true;
  }

  async runUntilIdle(maxTasks = 10_000): Promise<void> {
    let count = 0;
    while (await this.advanceToNextTask()) {
      count += 1;
      if (count > maxTasks) {
        throw new Error(
          `Virtual temporal runtime exceeded ${maxTasks} tasks without becoming idle.`,
        );
      }
    }
  }

  reset(time = 0): void {
    assertFiniteTime(time, 'time');
    this.cancelAll();
    this.currentTime = time;
  }
}

/**
 * The clock of a replay launch: installed before the page mounts, so that the
 * delays armed at mount wait for the replay instead of running on native
 * timers. Once released it behaves as a real clock, because the code that
 * resolved it keeps it: its remaining tasks run with the delay they had left.
 */
export class ɵCraftReplayTemporalRuntime extends VirtualCraftTemporalRuntime {
  private released?: Readonly<{ time: number; nativeTime: number }>;

  /**
   * Move the clock to the recorded `instant`, whose civil time is
   * `dateOrigin`. Pending deadlines move with it.
   */
  rebase(instant: number, dateOrigin?: number): void {
    if (!this.released) this[REBASE_VIRTUAL_TIME](instant, dateOrigin);
  }

  /** Hand the clock over to real time, for good. */
  release(): void {
    if (this.released) return;
    this.released = { time: super.now(), nativeTime: nativeMonotonicNow() };
    for (const task of this.tasks.values()) this.arm(task);
  }

  override now(): number {
    if (!this.released) return super.now();
    return (
      this.otherRuntime()?.now() ??
      this.released.time + nativeMonotonicNow() - this.released.nativeTime
    );
  }

  override dateNow(): number {
    if (!this.released) return super.dateNow();
    return this.otherRuntime()?.dateNow() ?? Date.now();
  }

  override schedule(
    callback: () => void,
    delayMs: number,
    options: TemporalScheduleOptions = {},
  ): TemporalTaskHandle {
    if (!this.released) return super.schedule(callback, delayMs, options);
    const other = this.otherRuntime();
    if (other) return other.schedule(callback, delayMs, options);
    const task = this.createTask(callback, delayMs, options);
    this.arm(task);
    return task;
  }

  override async advanceTo(time: number): Promise<void> {
    if (!this.released) await super.advanceTo(time);
  }

  override async advanceToNextTask(): Promise<boolean> {
    return this.released ? false : super.advanceToNextTask();
  }

  protected override takeNextDueTask(limit: number): TrackedTask | undefined {
    // Released by a task of the advance in progress: the rest is armed.
    return this.released ? undefined : super.takeNextDueTask(limit);
  }

  private otherRuntime(): CraftTemporalRuntime | undefined {
    return activeTemporalRuntimeOverride === this
      ? undefined
      : activeTemporalRuntimeOverride;
  }

  private arm(task: TrackedTask): void {
    if (task.snapshot().status !== 'pending') return;
    const timer = setTimeout(
      () => this.runTask(task),
      Math.max(0, task.snapshot().dueAt - this.now()),
    );
    task.onCancelled(() => clearTimeout(timer));
  }
}

export class TemporalCancelledError extends Error {
  constructor() {
    super('The Craft temporal task was cancelled.');
    this.name = 'TemporalCancelledError';
  }
}

function assertDelay(value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(
      `Temporal delay must be a finite non-negative number; received ${value}.`,
    );
  }
}

function assertFiniteTime(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Virtual ${name} must be finite; received ${value}.`);
  }
}

function compareTasks(
  left: TemporalTaskHandle,
  right: TemporalTaskHandle,
): number {
  const leftSnapshot = left.snapshot();
  const rightSnapshot = right.snapshot();
  return (
    leftSnapshot.dueAt - rightSnapshot.dueAt ||
    leftSnapshot.id - rightSnapshot.id
  );
}
