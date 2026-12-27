import {
  craftReplayAdapter,
  provideCraftReplayTransports,
  type CraftReplayTransportDefinition,
  type Provider,
} from '@craft-ts/core';
import { ɵcraftValueService } from '@craft-ts/core/internal';

/** The part of `MediaQueryList` a media source needs. */
export type CraftMediaQueryList = {
  readonly matches: boolean;
  /** `'not all'` when the browser could not parse the query. */
  readonly media: string;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
};

/** The browser APIs the sources read. A real `window` satisfies it. */
export type CraftBrowserEnvironment = {
  matchMedia?(query: string): CraftMediaQueryList;
  readonly innerWidth?: number;
  readonly innerHeight?: number;
  addEventListener?(
    type: 'resize' | 'orientationchange',
    listener: () => void,
  ): void;
  removeEventListener?(
    type: 'resize' | 'orientationchange',
    listener: () => void,
  ): void;
  readonly navigator?: Readonly<{
    clipboard?: Readonly<{ writeText(text: string): Promise<void> }>;
  }>;
};

export type CraftBrowserOptions = Readonly<{
  /** Replaces `window`, for tests (see `@craft-ts/browser/testing`). */
  environment?: CraftBrowserEnvironment;
}>;

/** Recorded values handed back by the replay runtime, by source key. */
export type CraftBrowserReplay = Readonly<{
  adapter: CraftReplayTransportDefinition;
  read(key: string): unknown;
  clear(): void;
  listen(listener: (key: string, data: unknown) => void): () => void;
}>;

export type CraftBrowserConfig = Readonly<{
  environment?: CraftBrowserEnvironment;
  replay: CraftBrowserReplay;
}>;

function createBrowserReplay(): CraftBrowserReplay {
  const values = new Map<string, unknown>();
  const listeners = new Set<(key: string, data: unknown) => void>();
  return {
    adapter: craftReplayAdapter({
      id: 'craft-browser',
      // Browser sources have no URL: nothing to match a connection against.
      match: () => false,
      // The channel already decides what may be recorded.
      record: ({ data }) => data,
      replay: ({ id, data }) => {
        values.set(id, data);
        for (const listener of listeners) listener(id, data);
      },
    }),
    read: (key) => values.get(key),
    clear: () => values.clear(),
    listen: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const browserConfigService = ɵcraftValueService(
  { name: 'CraftBrowserConfig', providedIn: 'manuallyProvidedAtRoot' },
  (inputs: { $provided: CraftBrowserConfig }) => inputs.$provided,
);

export function ɵinjectCraftBrowserConfig(): CraftBrowserConfig | null {
  try {
    return browserConfigService.CRAFT_BROWSER_CONFIG_META_DATA.inject();
  } catch {
    return null;
  }
}

/**
 * Registers the replay adapter of the browser sources. Without it they work,
 * but their values are neither recorded nor replayed.
 */
export function provideCraftBrowser(
  options: CraftBrowserOptions = {},
): Provider[] {
  const replay = createBrowserReplay();
  return [
    browserConfigService.provideCraftBrowserConfig({ ...options, replay }),
    ...provideCraftReplayTransports(replay.adapter),
  ];
}
