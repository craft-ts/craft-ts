/**
 * A wait on a source that is `idle` does not end by itself: nothing loads. It
 * goes on, since its params may depend on something that comes later, and says
 * so.
 */
import { isCraftDevelopment } from './craft-runtime-mode';
import { ɵinjectCraftSsrRuntime, type CraftSsrRuntime } from './craft-ssr';
import { DestroyRef, runInCraftContext } from './host/craft-compat';
import type { CraftInjector } from './host/craft-injector';
import { craftWatch } from './host/craft-signal';
import {
  ɵinjectCraftTemporalRuntime,
  type CraftTemporalRuntime,
  type TemporalTaskHandle,
} from './temporal-runtime';

/** Long enough for a session restored at startup to give the params. */
const IDLE_WAIT_WARNING_MS = 5_000;

/** What is waited for. */
export type CraftIdleWait = {
  injector: CraftInjector;
  /** Read inside a watch: whether the awaited source is `idle` now. */
  idle: () => boolean;
  source: string | undefined;
  abortSignal?: AbortSignal;
  temporalRuntime?: CraftTemporalRuntime;
};

export type CraftIdleWaitReporter = (wait: CraftIdleWait) => () => void;

/**
 * What a route gives the programs which wait for it. The reporter warns once, in
 * development, when a wait stays `idle`, and names the source in the failure of
 * a server render. Call what it returns once the wait is over.
 */
export function ɵidleWaitOfRoute(route: string): CraftIdleWaitReporter {
  return ({ injector, idle, source, abortSignal, temporalRuntime }) => {
    const name = source ? `"${source}"` : 'a source';
    let timer: TemporalTaskHandle | undefined;
    let warned = false;
    // One entry per wait: two of them may be worded alike, and one may end first.
    const held = {
      toString: () =>
        `${name}, awaited by route "${route}", is idle: nothing is loading it.`,
    };
    let server: CraftSsrRuntime | null = null;

    const quiet = () => {
      timer?.cancel();
      timer = undefined;
      server?.ɵwaits?.delete(held);
    };

    const report = () => {
      const destroyRef = injector.get(DestroyRef, null) ?? undefined;
      const clock = temporalRuntime ?? ɵinjectCraftTemporalRuntime();
      server = ɵinjectCraftSsrRuntime();
      const watch = craftWatch(() => {
        if (!idle() || abortSignal?.aborted) {
          quiet();
          return;
        }
        server?.ɵwaits?.add(held);
        if (warned || timer || !isCraftDevelopment(injector)) return;
        timer = clock.schedule(
          () => {
            warned = true;
            console.warn(
              `[craft] Still waiting after ${IDLE_WAIT_WARNING_MS / 1000}s for ${name}, awaited by route "${route}": it is idle, so nothing is loading it. Check what it needs to load (for instance params() or identifier() returning undefined, or a method never called), or do not wait for it: read value() and answer for the missing value.`,
            );
          },
          IDLE_WAIT_WARNING_MS,
          {
            kind: 'timeout',
            owner: 'craft-idle-wait',
            destroyRef,
            signal: abortSignal,
          },
        );
      });
      return () => {
        watch.destroy();
        quiet();
      };
    };
    try {
      return runInCraftContext(injector, report);
    } catch {
      // A diagnostic never breaks the wait, which fails on its own here.
      return () => undefined;
    }
  };
}
