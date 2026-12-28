import {
  CraftInjector,
  inject,
  runInCraftContext,
  untracked,
  type Provider,
} from './host/craft-compat';
import { ɵcraftValueService } from './craft-service';
import { provideCraftHttpTrace } from './craft-http-trace';
import { ɵinjectCraftRuntimeMode } from './craft-runtime-mode';
import type { ResourceAttemptEvents } from './resource-attempt-events';

/**
 * Development guard against silent loops: a component or service rebuilt over
 * and over, a loader restarting in a burst, one URL requested far more often
 * than a poll would, instances that outlive their replacement.
 *
 * None of these throws. The page keeps running, the console stays empty, and
 * the first symptom is a saturated server. The guard counts what the runtime
 * already sees (primitive creation and destruction, loader runs, HTTP traces)
 * over a sliding window and reports a *suspicion* — naming the primitive, its
 * kind and its frequency — when a count crosses a threshold.
 *
 * It is dev-only by construction: `provideLoopGuard()` installs nothing when
 * disabled or in production mode, and an application that never calls it pays
 * a single boolean check per primitive.
 */

export type LoopGuardKind =
  | 'instantiation'
  | 'loader-restart'
  | 'http-burst'
  | 'leaked-instance';

export interface LoopGuardThresholds {
  /** Length of the sliding window, in milliseconds. */
  readonly windowMs: number;
  /** Creations of the same primitive inside the window. */
  readonly instantiations: number;
  /** Loader starts of one primitive, per identifier when it has one. */
  readonly loaderRestarts: number;
  /** Requests to the same method + URL (query string ignored). */
  readonly httpRequests: number;
  /** Instances of one primitive alive at once, each created in the window. */
  readonly leakedInstances: number;
}

/**
 * A 5 s poll makes 2 requests in a 10 s window; these leave a wide margin
 * above that while still tripping within seconds on a real loop (a remount
 * loop makes tens of requests per second).
 */
export const DEFAULT_LOOP_GUARD_THRESHOLDS: LoopGuardThresholds = {
  windowMs: 10_000,
  instantiations: 20,
  loaderRestarts: 20,
  httpRequests: 20,
  leakedInstances: 10,
};

/**
 * Creations closer than this are one render wave (a list drawing its rows).
 * On a busy machine rows can be further apart, so a wave also lasts until the
 * end of the browser task that started it: see `currentTask` below.
 */
const WAVE_GAP_MS = 2;

export type LoopGuardExemption =
  | 'ignore'
  | Partial<Omit<LoopGuardThresholds, 'windowMs'>>;

export interface LoopGuardOptions {
  /** `false` installs nothing. Defaults to `true`; production mode is always off. */
  readonly enabled?: boolean;
  readonly thresholds?: Partial<LoopGuardThresholds>;
  /**
   * Once a key is suspected, refuse further instances and requests for it
   * (a `CraftLoopGuardError`), which stops a remount loop. Off by default.
   */
  readonly tripBreaker?: boolean;
  /**
   * Declared exceptions, by key: `'ignore'`, or higher thresholds. A key is a
   * primitive's short name (`query:sessions`), its full host path, or an HTTP
   * key (`GET /api/sessions`); a trailing `*` matches any suffix.
   */
  readonly exempt?: Readonly<Record<string, LoopGuardExemption>>;
  /** Called on each new suspicion (the page banner subscribes through this). */
  readonly onSuspected?: (suspicion: LoopSuspicion) => void;
  /** Mirror suspicions to `console.error`. Defaults to `true`. */
  readonly console?: boolean;
  /** Time source, for tests. Defaults to `performance.now()`. */
  readonly now?: () => number;
}

export interface LoopSuspicion {
  readonly kind: LoopGuardKind;
  /** Short name: `query:sessions`, or `GET /api/sessions`. */
  readonly name: string;
  /** Full key: the host path without instance ordinals, or the HTTP key. */
  readonly key: string;
  readonly count: number;
  readonly threshold: number;
  readonly windowMs: number;
  readonly perSecond: number;
  readonly alive?: number;
  readonly at: number;
  readonly message: string;
}

export interface LoopActivity {
  readonly kind: LoopGuardKind;
  readonly name: string;
  readonly key: string;
  /** Every occurrence since the guard started. */
  readonly total: number;
  /** Occurrences (render waves for creations) inside the current window. */
  readonly inWindow: number;
  readonly perSecond: number;
  readonly alive?: number;
  readonly tripped: boolean;
}

export class CraftLoopGuardError extends Error {
  readonly suspicion: LoopSuspicion;
  constructor(suspicion: LoopSuspicion) {
    super(suspicion.message);
    this.name = 'CraftLoopGuardError';
    this.suspicion = suspicion;
  }
}

export interface LoopGuardPrimitiveInfo {
  readonly kind: string;
  readonly name: string;
  readonly hostTags: readonly string[];
  readonly status?: () => string;
  /** The loader runs of the primitive, when it has a loader. */
  readonly attempts?: ResourceAttemptEvents;
  readonly injector?: CraftInjector;
}

export interface LoopGuard {
  readonly thresholds: LoopGuardThresholds;
  primitiveCreated(info: LoopGuardPrimitiveInfo): { release(): void };
  httpRequested(method: string, url: string): void;
  onSuspected(listener: (suspicion: LoopSuspicion) => void): () => void;
  reports(): readonly LoopSuspicion[];
  activity(): readonly LoopActivity[];
  /** Forgets every count, report and trip. */
  reset(): void;
}

type Bucket = {
  readonly kind: LoopGuardKind;
  readonly name: string;
  readonly key: string;
  total: number;
  waves: number[];
  lastAt: number;
  alive: number;
  /** Wave starts of instances created in the window (rows drawn together are one). */
  aliveSince: number[];
  /** Task in which the last creation wave started, for instantiations. */
  waveTask: number;
  /** Task in which the last wave of live instances started. */
  aliveTask: number;
  /** An instance was destroyed since the last creation wave started. */
  releasedSinceWave: boolean;
  lastReportAt: number;
  tripped: boolean;
};

const ORDINAL = /#\d+/g;

const glob = (pattern: string, value: string): boolean =>
  pattern.endsWith('*')
    ? value.startsWith(pattern.slice(0, -1))
    : pattern === value;

const defaultNow = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

const httpKey = (method: string, url: string): string =>
  `${method.toUpperCase()} ${url.split(/[?#]/, 1)[0]}`;

export function createLoopGuard(options: LoopGuardOptions = {}): LoopGuard {
  const thresholds: LoopGuardThresholds = {
    ...DEFAULT_LOOP_GUARD_THRESHOLDS,
    ...options.thresholds,
  };
  const now = options.now ?? defaultNow;
  const buckets = new Map<string, Bucket>();
  const suspicions: LoopSuspicion[] = [];
  const listeners = new Set<(suspicion: LoopSuspicion) => void>();
  if (options.onSuspected) listeners.add(options.onSuspected);

  let task = 0;
  let taskOpen = false;
  /**
   * Numbers the browser tasks in which primitives are created. A timer closes
   * the current one, after its microtasks; it is only armed by a creation and
   * never keeps a server alive.
   */
  const currentTask = (): number => {
    if (!taskOpen) {
      taskOpen = true;
      task += 1;
      const timer: unknown = setTimeout(() => {
        taskOpen = false;
      }, 0);
      (timer as { unref?: () => void }).unref?.();
    }
    return task;
  };

  const exemptionOf = (
    ...candidates: readonly string[]
  ): LoopGuardExemption | undefined => {
    for (const [pattern, exemption] of Object.entries(options.exempt ?? {})) {
      if (candidates.some((candidate) => glob(pattern, candidate))) {
        return exemption;
      }
    }
    return undefined;
  };

  const limitFor = (
    kind: LoopGuardKind,
    exemption: LoopGuardExemption | undefined,
  ): number => {
    const own =
      kind === 'instantiation'
        ? 'instantiations'
        : kind === 'loader-restart'
          ? 'loaderRestarts'
          : kind === 'http-burst'
            ? 'httpRequests'
            : 'leakedInstances';
    return (
      (exemption && exemption !== 'ignore' ? exemption[own] : undefined) ??
      thresholds[own]
    );
  };

  const bucketOf = (kind: LoopGuardKind, name: string, key: string): Bucket => {
    const id = `${kind}|${key}`;
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = {
        kind,
        name,
        key,
        total: 0,
        waves: [],
        lastAt: Number.NEGATIVE_INFINITY,
        alive: 0,
        aliveSince: [],
        waveTask: 0,
        aliveTask: 0,
        releasedSinceWave: false,
        lastReportAt: Number.NEGATIVE_INFINITY,
        tripped: false,
      };
      buckets.set(id, bucket);
    }
    return bucket;
  };

  const trim = (bucket: Bucket, at: number): void => {
    const from = at - thresholds.windowMs;
    while (bucket.waves.length > 0 && bucket.waves[0] < from) {
      bucket.waves.shift();
    }
    while (bucket.aliveSince.length > 0 && bucket.aliveSince[0] < from) {
      bucket.aliveSince.shift();
    }
  };

  const describe = (
    bucket: Bucket,
    count: number,
    threshold: number,
    perSecond: number,
  ): string => {
    const seconds = thresholds.windowMs / 1000;
    const rate = `${count} times in ${seconds}s (≈${perSecond.toFixed(1)}/s, threshold ${threshold})`;
    const where =
      bucket.key !== bucket.name
        ? ` in ${bucket.key.replace(` / ${bucket.name}`, '')}`
        : '';
    const hint =
      ' To allow it, declare { exempt: { "' +
      bucket.name +
      '": { … } } } in provideLoopGuard(); to stop it, enable { tripBreaker: true }.';
    switch (bucket.kind) {
      case 'instantiation':
        return `[craft:loop-guard] ${bucket.name}${where} was created ${rate}. The function declaring it is being re-run — a render or remount loop is likely.${hint}`;
      case 'loader-restart':
        return `[craft:loop-guard] The loader of ${bucket.name}${where} restarted ${rate}. Its params or the computation re-running it keep changing: check whether the loader itself writes a state they read.${hint}`;
      case 'http-burst':
        return `[craft:loop-guard] ${bucket.name} was requested ${rate}. That is far above a poll; check what re-triggers the request.${hint}`;
      case 'leaked-instance':
        return `[craft:loop-guard] ${bucket.name}${where} has ${bucket.alive} live instances created within ${seconds}s (threshold ${threshold}). Replaced instances are not being destroyed, so each one keeps running.${hint}`;
    }
  };

  const suspect = (bucket: Bucket, count: number, threshold: number): void => {
    const at = now();
    if (options.tripBreaker) bucket.tripped = true;
    // One report per key per window: a persisting loop shows its growing
    // frequency, not a flood.
    if (at - bucket.lastReportAt < thresholds.windowMs) return;
    bucket.lastReportAt = at;
    const perSecond = (count / thresholds.windowMs) * 1000;
    const suspicion: LoopSuspicion = {
      kind: bucket.kind,
      name: bucket.name,
      key: bucket.key,
      count,
      threshold,
      windowMs: thresholds.windowMs,
      perSecond,
      ...(bucket.kind === 'leaked-instance' ? { alive: bucket.alive } : {}),
      at: Date.now(),
      message: describe(bucket, count, threshold, perSecond),
    };
    suspicions.push(suspicion);
    if (suspicions.length > 100) suspicions.shift();
    if (options.console !== false && typeof console !== 'undefined') {
      console.error(suspicion.message);
    }
    for (const listener of listeners) {
      try {
        listener(suspicion);
      } catch {
        // A broken listener must not break the guard.
      }
    }
  };

  /**
   * Counts one occurrence. `gap` collapses creations into one wave; 0 counts
   * every occurrence.
   */
  const count = (
    kind: LoopGuardKind,
    name: string,
    key: string,
    gap: number,
    exemption: LoopGuardExemption | undefined,
  ): Bucket => {
    const bucket = bucketOf(kind, name, key);
    const at = now();
    bucket.total += 1;
    let startsWave = at - bucket.lastAt >= gap;
    if (gap > 0 && startsWave) {
      // Within one task, rows of a slow list are still one wave. A destruction
      // in between is a remount, which a synchronous loop does in one task.
      const running = currentTask();
      startsWave = running !== bucket.waveTask || bucket.releasedSinceWave;
      if (startsWave) {
        bucket.waveTask = running;
        bucket.releasedSinceWave = false;
      }
    }
    if (startsWave) {
      bucket.waves.push(at);
    }
    bucket.lastAt = at;
    trim(bucket, at);
    if (exemption !== 'ignore') {
      const limit = limitFor(kind, exemption);
      if (bucket.waves.length >= limit)
        suspect(bucket, bucket.waves.length, limit);
    }
    return bucket;
  };

  const refuse = (bucket: Bucket): void => {
    if (!bucket.tripped) return;
    const last = [...suspicions]
      .reverse()
      .find((entry) => entry.key === bucket.key);
    throw new CraftLoopGuardError(
      last ?? {
        kind: bucket.kind,
        name: bucket.name,
        key: bucket.key,
        count: bucket.waves.length,
        threshold: 0,
        windowMs: thresholds.windowMs,
        perSecond: 0,
        at: Date.now(),
        message: `[craft:loop-guard] ${bucket.name} refused by the circuit breaker.`,
      },
    );
  };

  const guard: LoopGuard = {
    thresholds,

    primitiveCreated(info) {
      const stripped = info.hostTags.map((tag) => tag.replace(ORDINAL, ''));
      const name = `${info.kind}:${info.name}`;
      // The host chain of a primitive can already end with its own tag.
      const key = (
        stripped[stripped.length - 1] === name ? stripped : [...stripped, name]
      ).join(' / ');
      const exemption = exemptionOf(name, key);

      const existing = buckets.get(`instantiation|${key}`);
      if (existing) refuse(existing);

      const previousAt = buckets.get(`instantiation|${key}`)?.lastAt;
      const creations = count(
        'instantiation',
        name,
        key,
        WAVE_GAP_MS,
        exemption,
      );
      refuse(creations);
      creations.alive += 1;
      // Live instances pile up over successive tasks; destructions do not
      // split the wave here, the destroyed ones are not alive.
      const at = creations.lastAt;
      if (previousAt === undefined || at - previousAt >= WAVE_GAP_MS) {
        const running = currentTask();
        if (running !== creations.aliveTask) {
          creations.aliveTask = running;
          creations.aliveSince.push(at);
        }
      }
      trim(creations, now());
      if (exemption !== 'ignore') {
        const limit = limitFor('leaked-instance', exemption);
        if (creations.aliveSince.length >= limit && creations.alive >= limit) {
          const leak = bucketOf('leaked-instance', name, key);
          leak.alive = creations.alive;
          suspect(leak, creations.aliveSince.length, limit);
        }
      }

      let released = false;
      let stopWatching: (() => void) | undefined;
      const release = (): void => {
        if (released) return;
        released = true;
        creations.alive = Math.max(0, creations.alive - 1);
        creations.releasedSinceWave = true;
        stopWatching?.();
      };

      const { attempts, status } = info;
      if (attempts) {
        // One bucket per identifier: a grid loading a detail per row runs many
        // loaders once each, not one loader many times. For the same reason the
        // first run of an instance is no restart: a list whose rows each declare
        // the query shares one key. It only adds to the total.
        let ran = false;
        const started = (identifier?: string): void => {
          const runKey =
            identifier === undefined ? key : `${key} (${identifier})`;
          if (ran) count('loader-restart', name, runKey, 0, exemption);
          else bucketOf('loader-restart', name, runKey).total += 1;
          ran = true;
        };
        // The runs themselves, not the status: a run that replaces one still in
        // flight leaves the status on 'loading' from the first to the last.
        let seen = false;
        const subscription = attempts.subscribe((event) => {
          if (event.type !== 'started') return;
          seen = true;
          started(event.identifier);
        });
        stopWatching = () => subscription.unsubscribe();
        // The first run starts while the primitive is built, before anyone can
        // subscribe; its status is only readable once it is complete.
        queueMicrotask(() => {
          if (released || seen || !status) return;
          try {
            const current = untracked(status);
            if (current === 'loading' || current === 'reloading') started();
          } catch {
            // Not readable: nothing to count.
          }
        });
      }

      return { release };
    },

    httpRequested(method, url) {
      const key = httpKey(method, url);
      const exemption = exemptionOf(key);
      const bucket = count('http-burst', key, key, 0, exemption);
      refuse(bucket);
    },

    onSuspected(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    reports: () => [...suspicions],

    activity() {
      const at = now();
      return [...buckets.values()]
        .map((bucket): LoopActivity => {
          trim(bucket, at);
          const inWindow =
            bucket.kind === 'leaked-instance'
              ? bucket.aliveSince.length
              : bucket.waves.length;
          return {
            kind: bucket.kind,
            name: bucket.name,
            key: bucket.key,
            total: bucket.total,
            inWindow,
            perSecond: (inWindow / thresholds.windowMs) * 1000,
            ...(bucket.kind === 'instantiation' ||
            bucket.kind === 'leaked-instance'
              ? { alive: bucket.alive }
              : {}),
            tripped: bucket.tripped,
          };
        })
        .filter(
          (entry) => entry.kind !== 'leaked-instance' || entry.inWindow > 0,
        )
        .sort((a, b) => b.inWindow - a.inWindow || b.total - a.total);
    },

    reset() {
      buckets.clear();
      suspicions.length = 0;
      taskOpen = false;
    },
  };
  return guard;
}

// ─── dependency injection ───────────────────────────────────────────────────

const loopGuardService = ɵcraftValueService(
  { name: 'LoopGuard', providedIn: 'toProvide' },
  (inputs: { $provided?: LoopGuard }) => inputs.$provided ?? null,
) as unknown as {
  provideLoopGuard: (value: LoopGuard) => unknown;
  LOOP_GUARD_META_DATA: { inject(): LoopGuard | null };
};

/** Flipped by the first `provideLoopGuard()`: until then the hooks cost one check. */
let loopGuardInstalled = false;

/** The guard in force, or `null` when none is provided or in production mode. */
export const ɵinjectLoopGuard = (): LoopGuard | null => {
  if (!loopGuardInstalled) return null;
  try {
    if (ɵinjectCraftRuntimeMode() === 'production') return null;
    return loopGuardService.LOOP_GUARD_META_DATA.inject();
  } catch {
    return null;
  }
};

/** The guard reachable from an injector, for code outside an injection context. */
export const ɵloopGuardOf = (injector: CraftInjector): LoopGuard | null => {
  if (!loopGuardInstalled) return null;
  try {
    return runInCraftContext(injector, () => ɵinjectLoopGuard());
  } catch {
    return null;
  }
};

export interface CraftLoopGuardGlobal {
  reports(): readonly LoopSuspicion[];
  activity(): readonly LoopActivity[];
  reset(): void;
}

const GLOBAL_KEY = '__CRAFT_LOOP_GUARD__';

/**
 * A bridge, a devtools panel or an end-to-end test reads the guard here
 * without instrumenting the application: `window.__CRAFT_LOOP_GUARD__`.
 */
export function craftLoopGuardGlobal(): CraftLoopGuardGlobal | undefined {
  return (globalThis as Record<string, unknown>)[GLOBAL_KEY] as
    | CraftLoopGuardGlobal
    | undefined;
}

/** Suspicions reported so far by the guard in this page (empty when none runs). */
export const craftLoopGuardReports = (): readonly LoopSuspicion[] =>
  craftLoopGuardGlobal()?.reports() ?? [];

/** Activity per primitive and per URL, busiest first. */
export const craftLoopGuardActivity = (): readonly LoopActivity[] =>
  craftLoopGuardGlobal()?.activity() ?? [];

/**
 * Installs the loop guard. Pass it in development only:
 *
 * ```ts
 * providers: [...(isCraftDevMode() ? provideLoopGuard({ tripBreaker: true }) : [])]
 * ```
 *
 * Returns no providers when `enabled` is `false`.
 */
export function provideLoopGuard(options: LoopGuardOptions = {}): Provider[] {
  if (options.enabled === false) return [];
  loopGuardInstalled = true;
  const guard = createLoopGuard(options);
  (globalThis as Record<string, unknown>)[GLOBAL_KEY] = {
    reports: () => guard.reports(),
    activity: () => guard.activity(),
    reset: () => guard.reset(),
  } satisfies CraftLoopGuardGlobal;
  return [
    loopGuardService.provideLoopGuard(guard) as Provider,
    provideCraftHttpTrace((context, next) => {
      if (ɵinjectCraftRuntimeMode() !== 'production') {
        try {
          guard.httpRequested(context.method, context.url);
        } catch (error) {
          return Promise.reject(error);
        }
      }
      return next();
    }),
  ];
}

/** Used by the registry: runs the guard hook for a primitive being created. */
export function ɵloopGuardPrimitiveCreated(
  info: LoopGuardPrimitiveInfo,
): { release(): void } | null {
  if (!loopGuardInstalled) return null;
  const guard = info.injector
    ? ɵloopGuardOf(info.injector)
    : ɵinjectLoopGuard();
  return guard ? untracked(() => guard.primitiveCreated(info)) : null;
}

/** Ambient injector, for the registry hook when none was passed. */
export const ɵcurrentInjector = (): CraftInjector | undefined => {
  try {
    return inject(CraftInjector, { optional: true }) ?? undefined;
  } catch {
    return undefined;
  }
};
