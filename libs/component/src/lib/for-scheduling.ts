import type { CraftInjector } from './host-runtime';
import {
  type CraftServiceProvider,
  type CraftTemporalRuntime,
  type TemporalTaskHandle,
} from '@craft-ts/core';
import {
  ɵdestroyCraftOwner,
  ɵcraftValueService,
  ɵonCraftTemporalRuntimeOverride,
  ɵresolveOptionalService,
  ɵSERVICE_NOT_FOUND,
} from '@craft-ts/core/internal';
import { craftDirective } from './directive';
import type { CraftDirective } from './types';

export type ForScheduleStrategy = 'sync' | 'frame';

export interface ForScheduleOptions {
  readonly enabled?: boolean;
  readonly strategy?: ForScheduleStrategy;
  readonly frameBudgetMs?: number;
}

export interface ForSchedulePolicy {
  readonly enabled: boolean;
  readonly strategy: ForScheduleStrategy;
  readonly frameBudgetMs: number;
}

export const SCHEDULE_FOR_DIRECTIVE = Symbol('schedule-for-directive');

export type ScheduleForDirective<
  Policy extends ForSchedulePolicy = ForSchedulePolicy,
> = CraftDirective & {
  readonly [SCHEDULE_FOR_DIRECTIVE]: Policy;
};

type NormalizedPolicy<Options extends ForScheduleOptions> = {
  readonly enabled: Options['enabled'] extends false ? false : true;
  readonly strategy: Options['strategy'] extends ForScheduleStrategy
    ? Options['strategy']
    : 'frame';
  readonly frameBudgetMs: Options['frameBudgetMs'] extends number
    ? Options['frameBudgetMs']
    : 4;
};

/**
 * Adds progressive rendering metadata to an `each` block.
 *
 * This is registered through the normal Craft directive factory so it remains
 * part of the directive authoring model. The renderer recognizes the marker
 * before the generic directive path, so its identity does not imply a DOM
 * wrapper or a CraftDirectiveRenderedNode.
 */
export function scheduleFor<const Options extends ForScheduleOptions>(
  options: Options = {} as Options,
): ScheduleForDirective<NormalizedPolicy<Options>> {
  const frameBudgetMs =
    typeof options.frameBudgetMs === 'number' && options.frameBudgetMs > 0
      ? options.frameBudgetMs
      : 4;
  const policy = {
    enabled: options.enabled !== false,
    strategy: options.strategy ?? 'frame',
    frameBudgetMs,
  } as NormalizedPolicy<Options>;

  const directive = craftDirective(
    'scheduleFor',
    {},
    {},
  ) as ScheduleForDirective<NormalizedPolicy<Options>>;
  Object.defineProperty(directive, SCHEDULE_FOR_DIRECTIVE, {
    value: Object.freeze(policy),
    enumerable: false,
  });
  return directive;
}

export interface CancelHandle {
  cancel(): void;
}

export interface ForScheduler {
  schedule(task: () => void): CancelHandle;
}

/** Injectable override used by deterministic tests and host integrations. */
const forSchedulerService = ɵcraftValueService(
  { name: 'ForScheduler', providedIn: 'toProvide' },
  (inputs: { $provided?: ForScheduler }) =>
    inputs.$provided ?? new SyncForScheduler(),
) as unknown as {
  ForScheduler: () => Generator<never, ForScheduler, unknown>;
  provideForScheduler: (value: ForScheduler) => CraftServiceProvider;
  FOR_SCHEDULER_META_DATA: { inject(): ForScheduler };
};
export const ForScheduler = forSchedulerService.ForScheduler;
export const provideForScheduler = (
  value: ForScheduler,
): CraftServiceProvider => forSchedulerService.provideForScheduler(value);
export const ɵinjectForSchedulerIn = (
  injector: CraftInjector,
): ForScheduler | null => {
  try {
    // Asked with a fallback: most lists have no scheduler provided, and an
    // absence answered with an error costs a stack trace for each list.
    const scheduler = ɵresolveOptionalService(
      forSchedulerService.FOR_SCHEDULER_META_DATA,
      injector,
    );
    return scheduler === ɵSERVICE_NOT_FOUND
      ? null
      : (scheduler as ForScheduler);
  } catch {
    return null;
  }
};

const NOOP_CANCEL: CancelHandle = { cancel: () => undefined };

export class SyncForScheduler implements ForScheduler {
  schedule(task: () => void): CancelHandle {
    task();
    return NOOP_CANCEL;
  }
}

type QueuedTask = {
  readonly task: () => void;
  cancelled: boolean;
};

export class FrameForScheduler implements ForScheduler {
  private readonly queue: QueuedTask[] = [];
  private frame: number | ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private readonly frameBudgetMs: number;

  constructor(frameBudgetMs = 4) {
    this.frameBudgetMs = frameBudgetMs;
  }

  schedule(task: () => void): CancelHandle {
    if (this.destroyed) return NOOP_CANCEL;

    const queued: QueuedTask = { task, cancelled: false };
    this.queue.push(queued);
    this.requestFrame();
    return {
      cancel: () => {
        queued.cancelled = true;
      },
    };
  }

  destroy(): void {
    this.destroyed = true;
    ɵdestroyCraftOwner(this, [
      () => {
        this.queue.length = 0;
      },
      () => {
        const frame = this.frame;
        this.frame = undefined;
        if (frame !== undefined) this.cancelFrame(frame);
      },
    ]);
  }

  private requestFrame(): void {
    if (this.frame !== undefined || this.destroyed || this.queue.length === 0) {
      return;
    }

    const request = globalThis.requestAnimationFrame;
    if (typeof request === 'function') {
      this.frame = request(() => {
        this.frame = undefined;
        this.flush();
      });
      return;
    }

    this.frame = globalThis.setTimeout(() => {
      this.frame = undefined;
      this.flush();
    }, 16);
  }

  private flush(): void {
    const started = now();
    while (this.queue.length > 0) {
      const queued = this.queue.shift();
      if (!queued) break;
      if (!queued.cancelled) queued.task();
      if (now() - started >= this.frameBudgetMs) break;
    }
    this.requestFrame();
  }

  private cancelFrame(frame: number | ReturnType<typeof setTimeout>): void {
    if (typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(frame as number);
    } else {
      globalThis.clearTimeout(frame as ReturnType<typeof setTimeout>);
    }
  }
}

function now(): number {
  return typeof globalThis.performance?.now === 'function'
    ? globalThis.performance.now()
    : Date.now();
}

export function createForScheduler(
  policy: ForSchedulePolicy,
  temporalRuntime?: CraftTemporalRuntime | (() => CraftTemporalRuntime),
): ForScheduler & { destroy?(): void } {
  if (!policy.enabled || policy.strategy === 'sync') {
    return new SyncForScheduler();
  }
  return temporalRuntime
    ? new TemporalForScheduler(
        policy.frameBudgetMs,
        typeof temporalRuntime === 'function'
          ? temporalRuntime
          : () => temporalRuntime,
      )
    : new FrameForScheduler(policy.frameBudgetMs);
}

/** Frame-sized slices scheduled on Craft's clock (virtual during replay). */
class TemporalForScheduler implements ForScheduler {
  private readonly queue: QueuedTask[] = [];
  private timer: TemporalTaskHandle | undefined;
  private destroyed = false;
  private readonly frameBudgetMs: number;
  private readonly getClock: () => CraftTemporalRuntime;
  private readonly removeOverrideListener: () => void;

  constructor(frameBudgetMs: number, getClock: () => CraftTemporalRuntime) {
    this.frameBudgetMs = frameBudgetMs;
    this.getClock = getClock;
    this.removeOverrideListener = ɵonCraftTemporalRuntimeOverride(() => {
      this.timer?.cancel();
      this.timer = undefined;
      this.requestSlice();
    });
  }

  schedule(task: () => void): CancelHandle {
    if (this.destroyed) return NOOP_CANCEL;
    const queued: QueuedTask = { task, cancelled: false };
    this.queue.push(queued);
    this.requestSlice();
    return {
      cancel: () => {
        queued.cancelled = true;
      },
    };
  }

  destroy(): void {
    this.destroyed = true;
    ɵdestroyCraftOwner(this, [
      () => this.removeOverrideListener(),
      () => {
        this.queue.length = 0;
      },
      () => {
        const timer = this.timer;
        this.timer = undefined;
        timer?.cancel();
      },
    ]);
  }

  private requestSlice(): void {
    if (this.timer || this.destroyed || !this.queue.length) return;
    const clock = this.getClock();
    this.timer = clock.schedule(
      () => {
        this.timer = undefined;
        const started = clock.now();
        while (this.queue.length) {
          const queued = this.queue.shift();
          if (queued && !queued.cancelled) queued.task();
          if (clock.now() - started >= this.frameBudgetMs) break;
        }
        this.requestSlice();
      },
      16,
      { kind: 'scheduleFor-frame', owner: 'scheduleFor' },
    );
  }
}

export function isScheduleForDirective(
  value: unknown,
): value is ScheduleForDirective {
  return (
    (typeof value === 'function' ||
      (typeof value === 'object' && value !== null)) &&
    SCHEDULE_FOR_DIRECTIVE in value
  );
}
