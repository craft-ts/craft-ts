// Loaded with `import()` by the first reaction that declares `crossTab: true`:
// nothing here reaches the initial bundle of an application that does not.
// Type imports only: see `cross-tab-scope.ts`.
import type { CraftPlatform } from './craft-platform';
import type { DestroyRef } from './host/craft-compat';

/** What the application gives the channel. */
export type CrossTabScope = {
  readonly platform: CraftPlatform | null;
  readonly channelName: string | null;
  readonly destroyRef: DestroyRef;
  readonly isReplaying: () => boolean;
};

/** The whole message: no parameter, result, identifier or user ever leaves. */
type CrossTabSignal = { readonly v: 1; readonly mutation: string };

/** Signals of one mutation inside this window count once. */
const SEND_GROUPING_MS = 50;
/** Longer than the send window, so that both ends of a burst reload once. */
const RECEIVE_GROUPING_MS = 100;

export type CrossTabLink = {
  /**
   * Tells the other tabs that this mutation succeeded here. `success` is the
   * event of the attempt: several queries report it, it is sent once.
   */
  publish(success: object): void;
};

type Hub = {
  join(
    mutation: string,
    reload: () => void,
    destroyRef: DestroyRef,
  ): CrossTabLink;
};

const hubs = new WeakMap<CrossTabScope, Hub | null>();

export function ɵjoinCrossTabReload(
  scope: CrossTabScope,
  mutation: string,
  reload: () => void,
  destroyRef: DestroyRef,
): CrossTabLink | undefined {
  let hub = hubs.get(scope);
  if (hub === undefined) hubs.set(scope, (hub = createHub(scope)));
  return hub?.join(mutation, reload, destroyRef);
}

function createHub(scope: CrossTabScope): Hub | null {
  const { platform, isReplaying } = scope;
  const channel = openChannel(scope);
  if (!channel) return null;
  const document = platform ? platform.document : globalThis.document;
  const reloads = new Map<string, Set<() => void>>();
  /** Received, not reloaded yet: grouping window, or a hidden tab. */
  const received = new Set<string>();
  /** Sent in the current window; `true` once it has to be sent again. */
  const sent = new Map<string, boolean>();
  const reported = new WeakSet<object>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let receiving = false;

  const later = (delay: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, delay);
    timers.add(timer);
  };

  const flush = () => {
    if (document?.visibilityState === 'hidden') return;
    const mutations = [...received];
    received.clear();
    if (isReplaying()) return;
    for (const mutation of mutations) {
      for (const reload of reloads.get(mutation) ?? []) reload();
    }
  };

  channel.onmessage = (event) => {
    if (isReplaying()) return;
    const mutation = readSignal(event.data);
    if (mutation === undefined || !reloads.has(mutation)) return;
    received.add(mutation);
    if (receiving) return;
    receiving = true;
    later(RECEIVE_GROUPING_MS, () => {
      receiving = false;
      flush();
    });
  };

  // A hidden tab keeps what it received and reloads once, when shown again.
  const onVisibility = () => {
    if (!receiving && received.size > 0) flush();
  };
  let stopWatching: (() => void) | undefined;
  if (document) {
    if (platform) {
      stopWatching = platform.listen(
        document,
        'visibilitychange',
        onVisibility,
      );
    } else {
      document.addEventListener('visibilitychange', onVisibility);
      stopWatching = () =>
        document.removeEventListener('visibilitychange', onVisibility);
    }
  }

  const post = (mutation: string) => {
    const signal: CrossTabSignal = { v: 1, mutation };
    try {
      channel.postMessage(signal);
    } catch {
      // A channel that fails leaves this tab as it was without `crossTab`.
    }
  };

  // The first success leaves at once (the page may navigate away right after);
  // the ones that follow inside the window leave together, once.
  const publish = (mutation: string) => {
    if (sent.has(mutation)) {
      sent.set(mutation, true);
      return;
    }
    sent.set(mutation, false);
    post(mutation);
    later(SEND_GROUPING_MS, () => {
      const again = sent.get(mutation);
      sent.delete(mutation);
      if (again) publish(mutation);
    });
  };

  // Runs at once when the application is already gone.
  scope.destroyRef.onDestroy(() => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    stopWatching?.();
    channel.onmessage = null;
    channel.close();
  });

  return {
    join(mutation, reload, destroyRef) {
      let entries = reloads.get(mutation);
      if (!entries) reloads.set(mutation, (entries = new Set()));
      entries.add(reload);
      destroyRef.onDestroy(() => {
        entries.delete(reload);
        if (entries.size === 0) reloads.delete(mutation);
      });
      return {
        publish(success) {
          if (reported.has(success)) return;
          reported.add(success);
          publish(mutation);
        },
      };
    },
  };
}

function openChannel({
  platform,
  channelName,
}: CrossTabScope): BroadcastChannel | undefined {
  // Without a platform, a document tells a page apart from a server process,
  // which has a `BroadcastChannel` too.
  if (!platform && typeof globalThis.document === 'undefined') return undefined;
  try {
    const scope = (platform ? platform.window : globalThis) as
      | { BroadcastChannel?: typeof BroadcastChannel }
      | undefined;
    const Channel = scope?.BroadcastChannel;
    if (!Channel) return undefined;
    return new Channel(channelName ?? defaultChannelName(platform));
  } catch {
    return undefined;
  }
}

function defaultChannelName(platform: CraftPlatform | null): string {
  const document = platform ? platform.document : globalThis.document;
  const base = document?.querySelector('base[href]')?.getAttribute('href');
  const path = base
    ? new URL(base, document?.baseURI ?? 'http://localhost/').pathname
    : '/';
  return `craft-ts:cross-tab:${path}`;
}

/** What a channel delivers is untrusted: anything else is ignored. */
function readSignal(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { v, mutation } = data as { v?: unknown; mutation?: unknown };
  return v === 1 &&
    typeof mutation === 'string' &&
    Object.keys(data).length === 2
    ? mutation
    : undefined;
}
