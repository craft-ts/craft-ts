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
  /** Resizes the window and notifies its `resize` listeners. */
  resize(size: FakeWindowSize): void;
  /** Listeners currently attached to `resize` or `orientationchange`. */
  windowListenerCount(type: FakeWindowEvent): number;
  /** Changes how the clipboard answers from now on. */
  setClipboard(clipboard: FakeClipboard): void;
  /** Every text written to the fake clipboard, in order. */
  readonly clipboardWrites: readonly string[];
}>;

type FakeWindowSize = Readonly<{ width: number; height: number }>;
type FakeWindowEvent = 'resize' | 'orientationchange';
/** `rejects` makes every write reject with that cause. */
type FakeClipboard =
  | 'granted'
  | 'denied'
  | 'unavailable'
  | Readonly<{ rejects: unknown }>;

export function createFakeBrowser(
  options: Readonly<{
    media?: Readonly<Record<string, boolean>>;
    /** Left out, the fake cannot answer: sources keep their server value. */
    windowSize?: FakeWindowSize;
    /** `'granted'` by default. */
    clipboard?: FakeClipboard;
  }> = {},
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
  let size = options.windowSize;
  let clipboardAnswer = options.clipboard ?? 'granted';
  const clipboardWrites: string[] = [];
  const windowListeners = {
    resize: new Set<() => void>(),
    orientationchange: new Set<() => void>(),
  };
  const clipboard = {
    writeText: async (text: string) => {
      if (clipboardAnswer === 'denied')
        throw new DOMException('Write permission denied.', 'NotAllowedError');
      if (typeof clipboardAnswer === 'object') throw clipboardAnswer.rejects;
      clipboardWrites.push(text);
    },
  };
  return {
    matchMediaCalls,
    clipboardWrites,
    environment: {
      get innerWidth() {
        return size?.width;
      },
      get innerHeight() {
        return size?.height;
      },
      addEventListener: (type, listener) => {
        windowListeners[type].add(listener);
      },
      removeEventListener: (type, listener) => {
        windowListeners[type].delete(listener);
      },
      navigator: {
        get clipboard() {
          return clipboardAnswer === 'unavailable' ? undefined : clipboard;
        },
      },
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
    // A real window fires `resize` even when a zoom leaves the size unchanged.
    resize: (next) => {
      size = next;
      for (const listener of [...windowListeners.resize]) listener();
    },
    windowListenerCount: (type) => windowListeners[type].size,
    setClipboard: (next) => {
      clipboardAnswer = next;
    },
  };
}
