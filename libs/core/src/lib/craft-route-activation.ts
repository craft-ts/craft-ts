import { ɵrecordRouteActivationProof } from './behavior-proof-recorder';
import { ɵcraftValueService } from './craft-service';

export type CraftRouteActivationEvent = Readonly<{
  activationId: string;
  navigationId?: number;
  url: string;
  routePath: string;
  /** The `craftRoutes` collection of the activated route, when it has one. */
  routeCollection?: string;
  componentName?: string;
  outcome: 'activated' | 'failed';
  /**
   * The tag of the exception whose `handleExceptions` handler answered
   * `renderComponent(...)`, once that component is mounted in the outlet. The
   * route did not activate (`outcome: 'failed'`), but it did what it declares.
   * Absent for every other failure: a thrown error, the global error
   * component, a redirect, a handler's component that could not be loaded.
   */
  renderedException?: string;
  /** The guards the route passed before it activated (`canActivate`…). */
  guards?: readonly string[];
  /**
   * The other routes this activation went through, when they declare a step:
   * the groups above the activated route and the routes below it that no
   * outlet displays.
   */
  otherRoutes?: readonly Readonly<{
    routePath: string;
    routeCollection?: string;
    guards: readonly string[];
  }>[];
  error?: string;
}>;

export type CraftRouteActivationWaiter = Readonly<{
  activationId: string;
  promise: Promise<CraftRouteActivationEvent>;
  cancel(): void;
}>;

type CraftRouteActivationTracker = {
  begin(url: string): void;
  publish(
    event: Omit<CraftRouteActivationEvent, 'activationId'>,
  ): CraftRouteActivationEvent;
  /** `timeoutMs: null` waits without a timer: the caller carries the limit. */
  waitFor(url: string, timeoutMs?: number | null): CraftRouteActivationWaiter;
  waitForNext(
    url: string,
    timeoutMs?: number | null,
  ): CraftRouteActivationWaiter;
  subscribe(listener: (event: CraftRouteActivationEvent) => void): () => void;
  /** `owner` (an outlet, a children load) has a page to show and has not yet. */
  hold(owner: object): void;
  /** Whether `owner` was still holding. */
  release(owner: object): boolean;
  /** Called at each `hold` and `release`, with whether anything still waits. */
  subscribeWaiting(listener: (waiting: boolean) => void): () => void;
};

type PendingActivation = {
  activationId: string;
  url: string;
  resolve: (event: CraftRouteActivationEvent) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | undefined;
};

function createCraftRouteActivationTracker(): CraftRouteActivationTracker {
  let sequence = 0;
  let lastEvent: CraftRouteActivationEvent | undefined;
  const pending = new Set<PendingActivation>();
  const listeners = new Set<(event: CraftRouteActivationEvent) => void>();
  const holders = new Set<object>();
  const waitingListeners = new Set<(waiting: boolean) => void>();
  const notifyWaiting = () => {
    for (const listener of waitingListeners) listener(holders.size > 0);
  };
  const matchesUrl = (left: string, right: string) =>
    normalizeUrl(left) === normalizeUrl(right);
  const createWaiter = (
    url: string,
    timeoutMs: number | null,
  ): CraftRouteActivationWaiter => {
    const activationId = `route-navigation-${++sequence}`;
    let resolve!: (event: CraftRouteActivationEvent) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<CraftRouteActivationEvent>(
      (resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
      },
    );
    const waiter: PendingActivation = {
      activationId,
      url,
      resolve,
      reject,
      timer:
        timeoutMs === null
          ? undefined
          : setTimeout(() => {
              pending.delete(waiter);
              reject(
                new Error(
                  `Timed out after ${timeoutMs} ms waiting for route activation at ${url}.`,
                ),
              );
            }, timeoutMs),
    };
    pending.add(waiter);
    return {
      activationId,
      promise,
      cancel: () => {
        if (!pending.delete(waiter)) return;
        clearTimeout(waiter.timer);
        reject(new Error(`Route activation wait cancelled for ${url}.`));
      },
    };
  };

  return {
    begin(url) {
      lastEvent = undefined;
      for (const waiter of pending) {
        if (matchesUrl(waiter.url, url)) continue;
        clearTimeout(waiter.timer);
        pending.delete(waiter);
        waiter.reject(
          new Error(`Route activation was superseded by navigation to ${url}.`),
        );
      }
    },
    publish(event) {
      const waiter = [...pending].find((candidate) =>
        matchesUrl(candidate.url, event.url),
      );
      const published: CraftRouteActivationEvent = {
        ...event,
        activationId: waiter?.activationId ?? `route-activation-${++sequence}`,
      };
      lastEvent = published;
      ɵrecordRouteActivationProof(published);
      for (const listener of listeners) {
        try {
          listener(published);
        } catch {
          // Diagnostics must never prevent the route transition from settling.
        }
      }
      if (waiter) {
        clearTimeout(waiter.timer);
        pending.delete(waiter);
        if (published.outcome === 'activated') waiter.resolve(published);
        else
          waiter.reject(
            new Error(
              published.error ??
                `Route activation failed for ${published.url}.`,
            ),
          );
      }
      return published;
    },
    waitFor(url, timeoutMs = 10_000) {
      const activationId = `route-navigation-${++sequence}`;
      if (lastEvent && matchesUrl(lastEvent.url, url)) {
        const currentEvent = { ...lastEvent, activationId };
        return {
          activationId,
          promise:
            currentEvent.outcome === 'activated'
              ? Promise.resolve(currentEvent)
              : Promise.reject(
                  new Error(
                    currentEvent.error ?? `Route activation failed for ${url}.`,
                  ),
                ),
          cancel: () => undefined,
        };
      }
      return createWaiter(url, timeoutMs);
    },
    waitForNext(url, timeoutMs = 10_000) {
      return createWaiter(url, timeoutMs);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hold(owner) {
      holders.add(owner);
      notifyWaiting();
    },
    release(owner) {
      const held = holders.delete(owner);
      if (held) notifyWaiting();
      return held;
    },
    subscribeWaiting(listener) {
      waitingListeners.add(listener);
      listener(holders.size > 0);
      return () => waitingListeners.delete(listener);
    },
  };
}

const craftRouteActivationTrackerService = ɵcraftValueService(
  { name: 'CraftRouteActivationTracker', providedIn: 'global' },
  createCraftRouteActivationTracker,
) as unknown as {
  CraftRouteActivationTracker: () => Generator<
    unknown,
    CraftRouteActivationTracker,
    unknown
  >;
  CRAFT_ROUTE_ACTIVATION_TRACKER_META_DATA: {
    inject(): CraftRouteActivationTracker;
  };
};

export const ɵinjectCraftRouteActivationTracker =
  (): CraftRouteActivationTracker =>
    craftRouteActivationTrackerService.CRAFT_ROUTE_ACTIVATION_TRACKER_META_DATA.inject();

function normalizeUrl(value: string): string {
  try {
    const url = new URL(value, 'http://craft-router.local');
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return value;
  }
}
