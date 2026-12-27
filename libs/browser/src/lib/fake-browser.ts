import type { CraftBrowserEnvironment } from './browser-config';

export type CraftFakeBrowser = Readonly<{
  environment: CraftBrowserEnvironment;
  /** Changes what a media query answers and notifies its listeners. */
  setMedia(query: string, matches: boolean): void;
  /** Makes the fake answer like a browser that cannot parse the query. */
  rejectMedia(query: string): void;
  /** Listeners currently attached to a query. */
  listenerCount(query: string): number;
  /** Every query `matchMedia` was called with, in order. */
  readonly matchMediaCalls: readonly string[];
}>;

export function createFakeBrowser(
  options: Readonly<{ media?: Readonly<Record<string, boolean>> }> = {},
): CraftFakeBrowser {
  const matches = new Map(Object.entries(options.media ?? {}));
  const listeners = new Map<string, Set<() => void>>();
  const rejected = new Set<string>();
  const matchMediaCalls: string[] = [];
  const listenersOf = (query: string) => {
    let set = listeners.get(query);
    if (!set) listeners.set(query, (set = new Set()));
    return set;
  };
  return {
    matchMediaCalls,
    environment: {
      matchMedia: (query) => {
        matchMediaCalls.push(query);
        return {
          get matches() {
            return !rejected.has(query) && (matches.get(query) ?? false);
          },
          media: rejected.has(query) ? 'not all' : query,
          addEventListener: (_type, listener) => {
            listenersOf(query).add(listener);
          },
          removeEventListener: (_type, listener) => {
            listenersOf(query).delete(listener);
          },
        };
      },
    },
    setMedia: (query, value) => {
      if ((matches.get(query) ?? false) === value) return;
      matches.set(query, value);
      for (const listener of [...listenersOf(query)]) listener();
    },
    rejectMedia: (query) => {
      rejected.add(query);
    },
    listenerCount: (query) => listenersOf(query).size,
  };
}
