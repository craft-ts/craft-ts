import { type Provider } from './host/craft-compat';
import { ɵcraftValueService } from './craft-service';

/**
 * The tiers of « smart loading » — when an async indicator is worth showing.
 *
 * - `after` — how long a source may take **before** an indicator appears. A
 *   response faster than this shows no indicator at all and the data is there
 *   directly. Defaults to `300`, the router's `stayMs`: the page and the
 *   components then wait the same time before admitting they are busy.
 * - `minimum` — once an indicator has appeared, the least time it stays, so a
 *   response landing just after it does not make it blink. Defaults to `400`.
 * - `slow` — after this long **since the request started**, the source is
 *   « slow »: `asyncPhase.slow` and an `asyncStateNode`'s `slow` handler step in.
 *   Defaults to `3000`.
 *
 * Only what is *displayed* is delayed. `status()`, `isLoading()` and
 * `aria-busy` are the immediate truth.
 */
export interface AsyncTimings {
  readonly after: number;
  readonly minimum: number;
  readonly slow: number;
}

/** The values used where no `provideAsyncTimings` says otherwise. */
export const DEFAULT_ASYNC_TIMINGS: AsyncTimings = Object.freeze({
  after: 300,
  minimum: 400,
  slow: 3000,
});

function validated(timings: Partial<AsyncTimings>): AsyncTimings {
  const merged = { ...DEFAULT_ASYNC_TIMINGS, ...timings };
  for (const key of ['after', 'minimum', 'slow'] as const) {
    const value = merged[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error(
        `CRAFT_ASYNC_TIMINGS_INVALID: provideAsyncTimings({ ${key} }) takes a finite number of milliseconds, 0 or more (received ${String(value)}).`,
      );
    }
  }
  return merged;
}

const asyncTimingsService = ɵcraftValueService(
  { name: 'AsyncTimings', providedIn: 'toProvide' },
  (inputs: { $provided?: Partial<AsyncTimings> }) =>
    validated(inputs.$provided ?? {}),
) as unknown as {
  provideAsyncTimings: (value?: Partial<AsyncTimings>) => Provider;
  ASYNC_TIMINGS_META_DATA: { inject(): AsyncTimings };
};

/**
 * Sets, for the application (or a subtree providing it), when an async
 * indicator appears, how long it stays and when a source counts as slow.
 * Every key is optional.
 *
 * ```ts
 * provideAsyncTimings({ after: 300, minimum: 400, slow: 3000 });
 * ```
 *
 * `{ after: 0, minimum: 0 }` shows every indicator at once and drops it with
 * the data — the behaviour without smart loading.
 */
export function provideAsyncTimings(
  timings: Partial<AsyncTimings> = {},
): Provider {
  // Fail where the provider is written, not when the first indicator mounts.
  validated(timings);
  return asyncTimingsService.provideAsyncTimings(timings);
}

/** The timings in force here; the defaults where none is provided. */
export const ɵinjectAsyncTimings = (): AsyncTimings => {
  try {
    return asyncTimingsService.ASYNC_TIMINGS_META_DATA.inject();
  } catch {
    return DEFAULT_ASYNC_TIMINGS;
  }
};
