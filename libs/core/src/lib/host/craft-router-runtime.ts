import type { CraftExceptionComponentInput } from '../craft-route-exceptions';

export type CraftLocation = {
  pathname: string;
  search: string;
  hash: string;
};

/**
 * Makes again a Back or Forward that was refused: same entry, no new one.
 * `arriving` runs once the browser is there, before the listeners. Answers
 * whether it got there, or `null` when that entry no longer exists.
 */
export type ɵCraftReplay = (arriving: () => void) => Promise<boolean> | null;

/** What an interceptor is given for a move it may make again later. */
export type ɵCraftRefusedLocation = CraftLocation & {
  readonly ɵreplay?: ɵCraftReplay;
};

/** The last refused move: gone once another entry is written over it. */
type RefusedMove = { index: number; url: string; gone: boolean };

/**
 * A move the browser was asked to make and has not made yet: a refused move
 * being undone, a Back of the application, or a refused move made again.
 */
/** An entry the browser stands on: its position, when it says, and its address. */
type Seen = { readonly position: number | undefined; readonly href: string };

type Flight = {
  /** The index of the entry it leads to. */
  readonly to: number;
  readonly undo?: boolean;
  readonly replay?: {
    readonly arriving: () => void;
    readonly done: (arrived: boolean) => void;
    readonly fail: (error: unknown) => void;
  };
  timer?: number;
  /** An anchor followed on the way, followed again once there. */
  anchor?: string;
};

export interface CraftHistory {
  get(): CraftLocation;
  getState(): unknown;
  listen(
    fn: (location: CraftLocation, source?: 'browser' | 'programmatic') => void,
  ): () => void;
  push(url: string, state?: unknown): void;
  replace(url: string, state?: unknown): void;
  skip(url: string, state?: unknown): void;
  /**
   * Goes back to the previous page, over the anchors followed on this one, when
   * the application wrote it, and says whether it did. Asked again before the
   * browser has moved, it does not go further back: it says `true`, or `false`
   * when something else was asked in between.
   */
  back?(): boolean;
  /**
   * Registers a check run before the browser's Back/Forward is applied;
   * returning `false` keeps the current entry (the browser's move is undone).
   */
  intercept?(allow: (next: CraftLocation) => boolean): () => void;
  dispose(): void;
}

export type CraftQueryParams = Record<string, string | string[]>;

export type CraftCompiledRoute = {
  path: string;
  /**
   * The `craftRoutes` collection that declared it: with the path, the name the
   * behaviour catalog gives the route (`route:<collection>:<path>`). Two lazy
   * children both at `''` differ only by it.
   */
  collection?: string;
  pathMatch?: 'full' | 'prefix';
  redirectTo?: string | ((...args: unknown[]) => unknown);
  children?: CraftCompiledRoute[];
  loadChildren?: () => Promise<readonly CraftCompiledRoute[] | unknown>;
  component?: unknown;
  loadComponent?: () => Promise<unknown> | unknown;
  data?: Record<string | symbol, unknown>;
  providers?: unknown[];
  /**
   * @internal Whether `providers` hold what the route declares with
   * `.withProviders(...)`, on top of the framework wiring: state the route
   * owns, one instance per injector.
   *
   * Maintainer note — why this marker exists.
   * Every compiled route has `providers` (the framework wiring added by
   * `craft-routes.ts`), so `providers.length > 0` cannot tell a route that
   * declares state of its own from one that does not. The marker is set, at the
   * two compile sites of `craft-routes.ts`, only when the user's factory
   * providers are non-empty, and read in one place: `takePreparedChain`
   * (`craft-route-preload.ts`).
   *
   * Why it matters: a preloaded level (`prepareRouteChains`) runs its guards and
   * resolvers in a route injector created under the injector of the route above,
   * possibly before the outlet that will render it exists. When the outlet
   * activates the route, `takePreparedChain` decides what to take:
   * 1. prepared under the very `parent` injector the outlet would use: the
   *    outlet adopts the whole injector. One instance, one lifetime; this
   *    holds whether or not the route owns providers. The outcome goes with it
   *    only if the activation under way started the chain: after a preload the
   *    steps run again.
   * 2. prepared under another injector (nested levels are prepared in advance,
   *    under the injector of the route above, not the outlet's). A preload is
   *    then dropped altogether; for a chain of the activation under way:
   *    - no `ɵownProviders`: the injector holds only framework wiring, nothing
   *      user-visible would exist twice. The outlet adopts only the outcome
   *      (resolved data / guard result), builds its own injector, and the
   *      prepared one is destroyed once the outcome settles.
   *    - `ɵownProviders`: adopting only the outcome would run resolvers against
   *      one instance of the route's services while the rendered tree uses
   *      another (two instances of the same state). Nothing is taken, the
   *      prepared injector is destroyed and the outlet starts from scratch.
   *
   * What unifying the paths would cost: always discarding loses the outcome of
   * nested `resolve`s, which then run one after the other when each outlet
   * activates instead of in parallel during the preload (parallelism
   * regression). Always taking only the outcome splits the instance of routes
   * with providers of their own (resolve and render see different services).
   * Keep both paths; `craft-route-preload.spec.ts` covers each.
   */
  ɵownProviders?: boolean;
  /** Set by `craftRoutes` on a route with an `errorComponent` and no steps. */
  ɵerrorComponent?: CraftExceptionComponentInput;
  title?: string;
  canActivate?: unknown[];
  canMatch?: unknown[];
  ssr?: {
    mode: 'block' | 'fallback' | 'client';
    timeoutMs?: number;
  };
};

export type CraftMatch = {
  pathname: string;
  search: string;
  hash: string;
  params: Record<string, string>;
  queryParams: CraftQueryParams;
  route: CraftCompiledRoute;
  routes: readonly CraftCompiledRoute[];
  data: Record<string | symbol, unknown>;
};

export function parseUrl(url: string): CraftLocation {
  const hashIndex = url.indexOf('#');
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
  const searchIndex = withoutHash.indexOf('?');
  const pathname =
    searchIndex === -1 ? withoutHash : withoutHash.slice(0, searchIndex);
  const search = searchIndex === -1 ? '' : withoutHash.slice(searchIndex);
  return {
    pathname: pathname || '/',
    search,
    hash,
  };
}

export function serializeLocation(location: CraftLocation): string {
  return `${location.pathname}${location.search}${location.hash}`;
}

/** Converts a browser URL into the router's normalized path/query/fragment URL. */
export function toCraftRouterUrl(url: string, useHashLocation = false): string {
  if (!useHashLocation) return url;
  if (url.startsWith('/#')) return url.slice(url.indexOf('#') + 1) || '/';
  if (url.startsWith('#')) return url.slice(1) || '/';
  return url;
}

/** Converts a normalized router URL to the browser URL selected by the strategy. */
export function toExternalCraftRouterUrl(
  url: string,
  useHashLocation = false,
): string {
  if (!useHashLocation) return url;
  const internalUrl = toCraftRouterUrl(url, true);
  return `/#${internalUrl.startsWith('/') ? internalUrl : `/${internalUrl}`}`;
}

/**
 * Decodes a part of an address, which anyone can write in a link. A malformed
 * `%` stays as written: throwing would leave the visitor without a page.
 */
export function decodeUrlPart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * A pathname spelled one way, so that `/café`, `/caf%C3%A9` compare equal while
 * an encoded `/` stays inside its segment.
 */
export function ɵnormalizePathname(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) => encodeURIComponent(decodeUrlPart(segment)))
    .join('/');
}

export function parseSearchParams(search: string): CraftQueryParams {
  const params: CraftQueryParams = {};
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw) {
    return params;
  }
  for (const pair of raw.split('&')) {
    if (!pair) {
      continue;
    }
    const eq = pair.indexOf('=');
    const key = decodeUrlPart(eq === -1 ? pair : pair.slice(0, eq));
    const value = decodeUrlPart(eq === -1 ? '' : pair.slice(eq + 1));
    const previous = Object.hasOwn(params, key) ? params[key] : undefined;
    if (Array.isArray(previous)) previous.push(value);
    else
      Object.defineProperty(params, key, {
        value: previous === undefined ? value : [previous, value],
        enumerable: true,
        writable: true,
        configurable: true,
      });
  }
  return params;
}

export function serializeSearchParams(params: CraftQueryParams): string {
  const pairs = Object.entries(params).flatMap(([key, value]) =>
    (Array.isArray(value) ? value : value ? [value] : []).map(
      (item) => encodeURIComponent(key) + '=' + encodeURIComponent(item),
    ),
  );
  return pairs.length ? '?' + pairs.join('&') : '';
}

export function readWindowLocation(
  win: Window,
  useHashLocation = false,
): CraftLocation {
  if (useHashLocation) {
    return parseUrl(toCraftRouterUrl(win.location.hash, true));
  }
  return {
    pathname: win.location.pathname || '/',
    search: win.location.search,
    hash: win.location.hash,
  };
}

// The position of an entry travels in its state, so that a refused Back or
// Forward can be undone by traversing back instead of rewriting the history.
// A plain object keeps its own keys; any other state is wrapped.
const HISTORY_INDEX_KEY = 'ɵcraftIndex';
const HISTORY_STATE_KEY = 'ɵcraftState';
// How many anchors were followed on the page of an entry: as many entries to
// cross, on top of one, to reach the page before.
const HISTORY_ANCHORS_KEY = 'ɵcraftAnchors';
// How long a traversal asked by the application is waited for. The browser says
// nothing when it does not move: a `beforeunload` prompt that is dismissed.
const TRAVERSAL_TIMEOUT_MS = 1000;
// A move the visitor agreed to is not given up on as long as a slow browser may
// still make it: giving up would ask them again.
const REPLAY_TIMEOUT_MS = 10_000;

function withHistoryIndex(
  state: unknown,
  index: number | undefined,
  anchors = 0,
): unknown {
  if (index === undefined) return state;
  const position = anchors
    ? { [HISTORY_INDEX_KEY]: index, [HISTORY_ANCHORS_KEY]: anchors }
    : { [HISTORY_INDEX_KEY]: index };
  if (state === null) return position;
  if (Object.getPrototypeOf(state) === Object.prototype) {
    return Object.assign({}, state, position);
  }
  return { [HISTORY_STATE_KEY]: state, ...position };
}

function readHistoryState(raw: unknown): {
  state: unknown;
  index: number | undefined;
  anchors: number;
} {
  if (typeof raw !== 'object' || raw === null || !(HISTORY_INDEX_KEY in raw)) {
    return { state: raw ?? null, index: undefined, anchors: 0 };
  }
  const {
    [HISTORY_INDEX_KEY]: index,
    [HISTORY_ANCHORS_KEY]: anchors,
    ...rest
  }: Record<string, unknown> = Object.fromEntries(Object.entries(raw));
  const state =
    HISTORY_STATE_KEY in rest
      ? rest[HISTORY_STATE_KEY]
      : Object.keys(rest).length
        ? rest
        : null;
  return {
    state,
    index: typeof index === 'number' ? index : undefined,
    anchors: typeof anchors === 'number' ? anchors : 0,
  };
}

/** Whether two locations differ at most by their anchor. */
function isSamePage(a: CraftLocation, b: CraftLocation): boolean {
  return (
    ɵnormalizePathname(a.pathname) === ɵnormalizePathname(b.pathname) &&
    a.search === b.search
  );
}

/** Where the browser stands in its history, for those that say it. */
function readEntryPosition(win: Window): number | undefined {
  if (!('navigation' in win)) return undefined;
  const { navigation } = win;
  if (typeof navigation !== 'object' || navigation === null) return undefined;
  if (!('currentEntry' in navigation)) return undefined;
  const entry = navigation.currentEntry;
  if (typeof entry !== 'object' || entry === null || !('index' in entry)) {
    return undefined;
  }
  return typeof entry.index === 'number' ? entry.index : undefined;
}

export function createBrowserHistory(
  win: Window,
  options: { useHashLocation?: boolean } = {},
): CraftHistory {
  const useHashLocation = options.useHashLocation ?? false;
  const listeners = new Set<
    (location: CraftLocation, source?: 'browser' | 'programmatic') => void
  >();
  const interceptors = new Set<(next: CraftLocation) => boolean>();
  let disposed = false;
  let current = readWindowLocation(win, useHashLocation);
  let {
    state: currentState,
    index: currentIndex,
    anchors: currentAnchors,
  } = readHistoryState(win.history.state);
  // The first entry is numbered at once: an entry that arrives without a number
  // is then a new one, made by an anchor, not one traversed back to.
  if (currentIndex === undefined) {
    try {
      win.history.replaceState(
        withHistoryIndex(win.history.state ?? null, 0),
        '',
      );
      currentIndex = 0;
    } catch {
      // A sandboxed frame refuses: the first push will number it.
    }
  }
  // The entry the browser stands on, as it was last seen.
  const look = (): Seen => ({
    position: readEntryPosition(win),
    href: win.location.href,
  });
  let seen = look();

  // A fragment link makes the browser add an entry the router did not write.
  const numberAnchorEntry = (
    event: PopStateEvent,
    before: Seen,
  ): void => {
    // jsdom says `undefined` where a browser says `null`.
    if ((event.state ?? null) !== null || currentIndex === undefined) return;
    if (!isSamePage(readWindowLocation(win, useHashLocation), current)) return;
    // The same address again (`#` included) writes over its entry, whatever the
    // position says: WebKit moves it and adds none. For another one only the
    // position tells an added entry from a replaced or an older one, and an
    // entry whose place is unknown stays unnumbered.
    const added =
      seen.href === before.href
        ? 0
        : before.position === undefined || seen.position === undefined
          ? undefined
          : Math.sign(seen.position - before.position);
    if (added === undefined) return;
    if (added < 0) return;
    const index = currentIndex + added;
    win.history.replaceState(
      withHistoryIndex(null, index, currentAnchors + added),
      '',
    );
    if (added && refusedMove && refusedMove.index >= index) {
      refusedMove.gone = true;
    }
  };

  // One move at a time: what is asked while the browser is on the way waits for
  // it to be there, in order, so that the last asked is where it ends.
  let flight: Flight | undefined;
  const queue: Array<() => void> = [];
  const drain = (): void => {
    while (!flight && queue.length) queue.shift()?.();
  };
  const expire = (): void => {
    const trip = flight;
    flight = undefined;
    trip?.replay?.done(false);
    drain();
  };
  const fly = (trip: Flight, patience: number): void => {
    flight = trip;
    // In two steps: a busy page runs the first before the `popstate` it is
    // waiting for, which then comes before the second.
    trip.timer = win.setTimeout(() => {
      trip.timer = win.setTimeout(expire, 50);
    }, patience - 50);
  };

  let refusedMove: RefusedMove | undefined;
  const gaveUp = Promise.resolve(false);
  const alreadyThere = Promise.resolve(true);
  const replayOf =
    (move: RefusedMove): ɵCraftReplay =>
    (arriving) => {
      if (disposed) return gaveUp;
      if (move.gone || currentIndex === undefined) return null;
      // The visitor went there in the meantime.
      if (currentIndex === move.index) {
        return serializeLocation(current) === move.url ? alreadyThere : null;
      }
      return new Promise<boolean>((done, fail) => {
        const start = (): void => {
          if (disposed || move.gone || currentIndex === undefined) {
            return done(false);
          }
          fly(
            { to: move.index, replay: { arriving, done, fail } },
            REPLAY_TIMEOUT_MS,
          );
          win.history.go(move.index - currentIndex);
        };
        if (flight) queue.push(start);
        else start();
      });
    };

  // The browser has already moved: ask the interceptors, and if one refuses,
  // go back to the entry the user was on instead of applying the move.
  const allowed = (next: CraftLocation): boolean => {
    const { index } = readHistoryState(win.history.state);
    const delta =
      index !== undefined && currentIndex !== undefined
        ? currentIndex - index
        : 0;
    // Claimed before asking: an interceptor may navigate right away.
    if (delta) flight = { to: currentIndex as number, undo: true };
    const move =
      delta && index !== undefined
        ? { index, url: serializeLocation(next), gone: false }
        : undefined;
    const asked: ɵCraftRefusedLocation = move
      ? { ...next, ɵreplay: replayOf(move) }
      : next;
    let refused = false;
    for (const allow of interceptors) refused = !allow(asked) || refused;
    if (refused) refusedMove = move;
    if (!refused) {
      if (delta) {
        flight = undefined;
        drain();
      }
    } else if (delta) {
      win.history.go(delta);
    } else {
      // An entry the router did not write has no known position.
      win.history.pushState(
        withHistoryIndex(currentState, currentIndex, currentAnchors),
        '',
        toExternalCraftRouterUrl(serializeLocation(current), useHashLocation),
      );
      seen = look();
    }
    return !refused;
  };

  const notify = (source: 'browser' | 'programmatic'): void => {
    if (disposed) {
      return;
    }
    for (const listener of listeners) {
      listener(current, source);
    }
  };

  const writeEntry = (
    mode: 'push' | 'replace',
    url: string,
    state: unknown,
  ): void => {
    if (mode === 'push') {
      if (currentIndex === undefined) {
        currentIndex = 0;
        win.history.replaceState(
          withHistoryIndex(win.history.state ?? null, currentIndex),
          '',
        );
      }
      // Counted once written: a refused address adds no entry.
      win.history.pushState(
        withHistoryIndex(state, currentIndex + 1),
        '',
        toExternalCraftRouterUrl(url, useHashLocation),
      );
      currentIndex += 1;
      currentAnchors = 0;
      // A push drops the entries ahead.
      if (refusedMove && refusedMove.index >= currentIndex) {
        refusedMove.gone = true;
      }
    } else {
      // Another page written over an anchor entry: that entry starts it. The
      // same page with another query keeps the anchors under it.
      const anchors =
        ɵnormalizePathname(
          readWindowLocation(win, useHashLocation).pathname,
        ) === ɵnormalizePathname(parseUrl(url).pathname)
          ? currentAnchors
          : 0;
      win.history.replaceState(
        withHistoryIndex(state, currentIndex, anchors),
        '',
        toExternalCraftRouterUrl(url, useHashLocation),
      );
      currentAnchors = anchors;
      if (refusedMove && refusedMove.index === currentIndex) {
        refusedMove.gone = true;
      }
    }
    seen = look();
  };

  const write = (
    mode: 'push' | 'replace',
    url: string,
    state: unknown,
  ): void => {
    const nextState = state === undefined ? null : state;
    if (!flight) {
      writeEntry(mode, url, nextState);
      current = readWindowLocation(win, useHashLocation);
    } else {
      // The application moves now, the address once the browser is there.
      flight.anchor = undefined;
      queue.push(() => {
        if (!disposed) writeEntry(mode, url, nextState);
      });
      current = parseUrl(url);
    }
    currentState = nextState;
    notify('programmatic');
  };

  const follow = (): void => {
    const next = readWindowLocation(win, useHashLocation);
    if (!allowed(next)) return;
    current = readWindowLocation(win, useHashLocation);
    ({
      state: currentState,
      index: currentIndex,
      anchors: currentAnchors,
    } = readHistoryState(win.history.state));
    notify('browser');
  };

  // An anchor adds an entry with no state.
  const isAnchorEntry = (event: PopStateEvent): boolean =>
    (event.state ?? null) === null && win.location.href.includes('#');

  const land = (event: PopStateEvent): void => {
    const trip = flight;
    if (!trip) return follow();
    const arrived = readHistoryState(event.state ?? win.history.state);
    const there = arrived.index === trip.to;
    if (!trip.undo) {
      // An anchor followed on the way, not the move that was asked.
      if (isAnchorEntry(event)) {
        trip.anchor = win.location.hash || '#';
        return;
      }
      // Firefox adds that entry first, and then counts the move from it.
      if (!there && trip.anchor && arrived.index !== undefined) {
        win.history.go(trip.to - arrived.index);
        return;
      }
    }
    flight = undefined;
    win.clearTimeout(trip.timer);
    // The refused move is undone: nothing moved for the application.
    if (there && trip.undo) return drain();
    if (there && queue.length) {
      // Something else was asked since: only the place in history is taken.
      ({ index: currentIndex, anchors: currentAnchors } = arrived);
      trip.replay?.done(true);
      drain();
    } else if (there && trip.replay) {
      // The move the blockers have just agreed to: they are not asked again.
      current = readWindowLocation(win, useHashLocation);
      ({
        state: currentState,
        index: currentIndex,
        anchors: currentAnchors,
      } = arrived);
      try {
        trip.replay.arriving();
        notify('browser');
        trip.replay.done(true);
      } catch (error) {
        trip.replay.fail(error);
      }
      drain();
    } else {
      trip.replay?.done(false);
      drain();
      if (!flight) follow();
    }
    if (trip.anchor && !flight) win.location.hash = trip.anchor;
  };

  const onPopState = (event: PopStateEvent): void => {
    const before = seen;
    seen = look();
    // An anchor drops the entries ahead: a move forward will not be made.
    if (flight && flight.to > (currentIndex ?? 0) && isAnchorEntry(event)) {
      win.clearTimeout(flight.timer);
      expire();
    }
    try {
      if (!flight || flight.undo) numberAnchorEntry(event, before);
    } finally {
      // An entry that cannot be numbered is followed all the same.
      land(event);
    }
  };
  win.addEventListener('popstate', onPopState);
  const onHashChange = (): void => {
    // Fired for the refused move itself while it is being undone.
    if (flight) return;
    const next = readWindowLocation(win, useHashLocation);
    if (serializeLocation(next) === serializeLocation(current)) return;
    if (!allowed(next)) return;
    current = next;
    ({
      state: currentState,
      index: currentIndex,
      anchors: currentAnchors,
    } = readHistoryState(win.history.state));
    notify('browser');
  };
  if (useHashLocation) win.addEventListener('hashchange', onHashChange);

  return {
    get: () => current,
    getState: () => currentState,
    listen(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    push(url, state) {
      write('push', url, state);
    },
    replace(url, state) {
      write('replace', url, state);
    },
    skip(url, state) {
      currentState = state === undefined ? null : state;
      current = parseUrl(url);
      notify('programmatic');
    },
    back() {
      // The index is written by the router: the entries up to it are its own.
      const entries = currentAnchors + 1;
      if (currentIndex === undefined || currentIndex < entries) return false;
      // Already on the way. With something else asked since, the previous page
      // is no longer the one this Back would reach.
      if (flight) return !queue.length;
      fly({ to: currentIndex - entries }, TRAVERSAL_TIMEOUT_MS);
      if (entries === 1) win.history.back();
      else win.history.go(-entries);
      return true;
    },
    intercept(allow) {
      interceptors.add(allow);
      return () => {
        interceptors.delete(allow);
      };
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      interceptors.clear();
      win.removeEventListener('popstate', onPopState);
      win.clearTimeout(flight?.timer);
      // What waits to be done is now given up.
      expire();
      if (useHashLocation) win.removeEventListener('hashchange', onHashChange);
      listeners.clear();
    },
  };
}

export function createMemoryHistory(initialUrl = '/'): CraftHistory {
  let current = parseUrl(initialUrl);
  let currentState: unknown = null;
  const listeners = new Set<
    (location: CraftLocation, source?: 'browser' | 'programmatic') => void
  >();

  const notify = (): void => {
    for (const listener of listeners) {
      listener(current, 'programmatic');
    }
  };

  const setLocation = (url: string, state?: unknown): void => {
    currentState = state === undefined ? null : state;
    current = parseUrl(url);
    notify();
  };

  return {
    get: () => current,
    getState: () => currentState,
    listen(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    push(url, state) {
      setLocation(url, state);
    },
    replace(url, state) {
      setLocation(url, state);
    },
    skip(url, state) {
      setLocation(url, state);
    },
    dispose() {
      listeners.clear();
    },
  };
}

export function splitPath(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

function splitRoutePath(path: string): string[] {
  if (path === '**') {
    return ['**'];
  }
  return path.split('/').filter((segment) => segment.length > 0);
}

function isOptionalParam(segment: string): boolean {
  return segment.startsWith(':') && segment.endsWith('?');
}

function paramName(segment: string): string {
  return segment.slice(1).replace(/\?$/, '');
}

type SegmentMatch = {
  consumed: number;
  params: Record<string, string>;
} | null;

function matchSegments(
  routePath: string,
  remaining: readonly string[],
  pathMatch: 'full' | 'prefix' = 'prefix',
): SegmentMatch {
  if (routePath === '**') {
    return { consumed: remaining.length, params: {} };
  }

  const segments = splitRoutePath(routePath);
  const params: Record<string, string> = {};
  let index = 0;

  for (const segment of segments) {
    if (segment === '**') {
      return { consumed: remaining.length, params };
    }
    if (isOptionalParam(segment)) {
      if (index < remaining.length) {
        params[paramName(segment)] = decodeUrlPart(remaining[index]);
        index += 1;
      }
      continue;
    }
    if (index >= remaining.length) {
      return null;
    }
    if (segment.startsWith(':')) {
      params[paramName(segment)] = decodeUrlPart(remaining[index]);
      index += 1;
      continue;
    }
    if (decodeUrlPart(segment) !== decodeUrlPart(remaining[index])) {
      return null;
    }
    index += 1;
  }

  if (pathMatch === 'full' && index !== remaining.length) {
    return null;
  }

  return { consumed: index, params };
}

function mergeData(
  routes: readonly CraftCompiledRoute[],
): Record<string | symbol, unknown> {
  const data: Record<string | symbol, unknown> = {};
  for (const route of routes) {
    if (!route.data) {
      continue;
    }
    Object.assign(data, route.data);
  }
  return data;
}

function matchRouteList(
  routes: readonly CraftCompiledRoute[],
  remaining: readonly string[],
  ancestors: readonly CraftCompiledRoute[],
  params: Record<string, string>,
  location: CraftLocation,
): CraftMatch | null {
  for (const route of routes) {
    const pathMatch =
      route.pathMatch ??
      (route.path === '' && !route.children ? 'full' : 'prefix');
    const segmentMatch = matchSegments(route.path, remaining, pathMatch);
    if (!segmentMatch) {
      continue;
    }

    const nextRemaining = remaining.slice(segmentMatch.consumed);
    const nextParams = { ...params, ...segmentMatch.params };
    const chain = [...ancestors, route];

    if (route.children && route.children.length > 0) {
      const childMatch = matchRouteList(
        route.children,
        nextRemaining,
        chain,
        nextParams,
        location,
      );
      if (childMatch) {
        return childMatch;
      }
      if (nextRemaining.length > 0) {
        continue;
      }
    }

    if (nextRemaining.length > 0 && route.path !== '**') {
      continue;
    }

    return {
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
      params: nextParams,
      queryParams: parseSearchParams(location.search),
      route,
      routes: chain,
      data: mergeData(chain),
    };
  }

  return null;
}

export function resolveRedirectUrl(
  redirectTo: string,
  match: CraftMatch,
): string {
  const absolute = redirectTo.startsWith('/') ? redirectTo : `/${redirectTo}`;
  const parsed = parseUrl(absolute);
  return `${buildPathFromTemplate(parsed.pathname, match.params)}${parsed.search}${parsed.hash}`;
}

export function matchCraftRoutes(
  routes: unknown,
  location: CraftLocation,
): CraftMatch | null {
  return matchFollowing(routes, location, resolveRedirectTarget);
}

/**
 * The match of the router: it follows the `redirectTo` strings and stops on a
 * route whose `redirectTo` is a function, which only the router runs.
 */
export function ɵmatchCraftRoutes(
  routes: unknown,
  location: CraftLocation,
  /** Told the addresses of `redirectTo` strings that lead back to one of them. */
  onCycle?: (chain: readonly string[]) => void,
): CraftMatch | null {
  return matchFollowing(routes, location, stringRedirectTarget, onCycle);
}

function stringRedirectTarget(match: CraftMatch): string | null {
  const redirectTo = match.route.redirectTo;
  return typeof redirectTo === 'string' && redirectTo.length > 0
    ? redirectTo
    : null;
}

function matchFollowing(
  routes: unknown,
  location: CraftLocation,
  redirectTargetOf: (match: CraftMatch) => string | null,
  onCycle?: (chain: readonly string[]) => void,
): CraftMatch | null {
  if (!Array.isArray(routes)) {
    return null;
  }
  const compiled = routes as CraftCompiledRoute[];
  const seen = new Set<string>();
  let current: CraftLocation = {
    ...location,
    pathname: location.pathname || '/',
  };

  for (;;) {
    const key = serializeLocation(current);
    if (seen.has(key)) {
      onCycle?.([...seen, key]);
      return null;
    }
    seen.add(key);
    const match = matchRouteList(
      compiled,
      splitPath(current.pathname),
      [],
      {},
      current,
    );
    if (!match) {
      return null;
    }
    const redirectUrl = redirectTargetOf(match);
    if (!redirectUrl) {
      return match;
    }
    current = parseUrl(resolveRedirectUrl(redirectUrl, match));
  }
}

function resolveRedirectTarget(match: CraftMatch): string | null {
  const redirectTo = match.route.redirectTo;
  if (typeof redirectTo === 'string') {
    return redirectTo.length > 0 ? redirectTo : null;
  }
  if (typeof redirectTo !== 'function') {
    return null;
  }
  try {
    return coerceRedirectUrl(redirectTo());
  } catch {
    return null;
  }
}

function coerceRedirectUrl(result: unknown): string | null {
  if (typeof result === 'string' && result.length > 0) {
    return result;
  }
  if (
    result &&
    typeof result === 'object' &&
    typeof (result as { next?: unknown }).next === 'function'
  ) {
    try {
      const step = (result as Iterator<unknown>).next();
      if (step.done) {
        return coerceRedirectUrl(step.value);
      }
    } catch {
      return null;
    }
  }
  return null;
}

function hasUnresolvedLoadChildren(route: CraftCompiledRoute): boolean {
  return (
    typeof route.loadChildren === 'function' &&
    !(route.children && route.children.length > 0)
  );
}

export function findUnresolvedLoadChildrenRoute(
  routes: readonly CraftCompiledRoute[],
  remaining: readonly string[],
): CraftCompiledRoute | null {
  for (const route of routes) {
    const pathMatch =
      route.pathMatch ??
      (route.path === '' && !route.children && !route.loadChildren
        ? 'full'
        : 'prefix');
    const segmentMatch = matchSegments(route.path, remaining, pathMatch);
    if (!segmentMatch) {
      continue;
    }

    const nextRemaining = remaining.slice(segmentMatch.consumed);

    if (route.children && route.children.length > 0) {
      const nested = findUnresolvedLoadChildrenRoute(
        route.children,
        nextRemaining,
      );
      if (nested) {
        return nested;
      }
    }

    if (hasUnresolvedLoadChildren(route)) {
      return route;
    }
  }

  return null;
}

function routeActivatesOutlet(route: CraftCompiledRoute): boolean {
  return route.component != null || typeof route.loadComponent === 'function';
}

export function sliceCraftMatchForOutlet(match: CraftMatch): {
  activated: CraftMatch;
  child: CraftMatch | null;
} {
  const index = match.routes.findIndex(routeActivatesOutlet);
  if (index === -1) {
    return { activated: match, child: null };
  }
  const remaining = match.routes.slice(index);
  const childRoutes = match.routes.slice(index + 1);
  return {
    activated: {
      ...match,
      route: remaining[0],
      routes: remaining,
    },
    child:
      // Without a component below there is nothing for a nested outlet: these
      // routes belong to this one, which runs their guards.
      !childRoutes.some(routeActivatesOutlet)
        ? null
        : {
            ...match,
            route: childRoutes[childRoutes.length - 1],
            routes: childRoutes,
          },
  };
}

function normalizeLoadedChildren(loaded: unknown): CraftCompiledRoute[] {
  if (Array.isArray(loaded)) {
    return loaded as CraftCompiledRoute[];
  }
  if (
    loaded &&
    typeof loaded === 'object' &&
    'toRoutes' in loaded &&
    typeof (loaded as { toRoutes: unknown }).toRoutes === 'function'
  ) {
    return normalizeLoadedChildren(
      (loaded as { toRoutes: () => unknown }).toRoutes(),
    );
  }
  if (loaded && typeof loaded === 'object' && 'default' in loaded) {
    return normalizeLoadedChildren((loaded as { default: unknown }).default);
  }
  throw new Error(
    'loadChildren must return a craftRoutes collection or a Craft compiled route array.',
  );
}

/**
 * The routes of one application. The compiled routes serve every application
 * of the process (each request of a server is one), while the router writes on
 * a route what its `loadChildren` and `loadComponent` gave: each application
 * writes on its own copy, so what was computed for a visitor stays with them.
 * A module loaded by `import()` stays shared, by the module cache.
 */
export function ownCraftRoutes(
  routes: readonly CraftCompiledRoute[],
): CraftCompiledRoute[] {
  assertCompiledSteps(routes);
  return routes.map((route) =>
    route.children
      ? { ...route, children: ownCraftRoutes(route.children) }
      : { ...route },
  );
}

/**
 * `craftRoutes` moves the steps of a route where the outlet reads them. Still
 * on the route, they come from one written by hand, and nothing would run them.
 */
export function assertCompiledSteps(
  routes: readonly CraftCompiledRoute[],
): void {
  for (const route of routes) {
    const steps = ['canMatch', 'canActivate', 'holdUntil'].filter(
      (step) => (route as Record<string, unknown>)[step] !== undefined,
    );
    if (steps.length > 0) {
      throw new Error(
        `Route "${route.path}" declares ${steps.join(', ')} outside a craftRoutes collection: it would never run. Declare the route in a \`craftRoutes\` and give the router its \`toRoutes()\`.`,
      );
    }
    if (route.children) assertCompiledSteps(route.children);
  }
}

const loadChildrenInflight = new WeakMap<CraftCompiledRoute, Promise<void>>();

async function ensureChildrenLoaded(
  route: CraftCompiledRoute,
  runInContext: <T>(load: () => T) => T,
): Promise<void> {
  if (!hasUnresolvedLoadChildren(route)) {
    return;
  }
  const existing = loadChildrenInflight.get(route);
  if (existing) {
    await existing;
    return;
  }
  const pending = Promise.resolve(
    runInContext(() => route.loadChildren!()),
  ).then(
    (loaded) => {
      route.children = ownCraftRoutes(normalizeLoadedChildren(loaded));
      route.loadChildren = undefined;
      loadChildrenInflight.delete(route);
    },
    (error) => {
      loadChildrenInflight.delete(route);
      throw error;
    },
  );
  loadChildrenInflight.set(route, pending);
  await pending;
}

/** `runInContext` gives `loadChildren` the injector of the application. */
export function matchCraftRoutesAsync(
  routes: unknown,
  location: CraftLocation,
  runInContext: <T>(load: () => T) => T = (load) => load(),
): Promise<CraftMatch | null> {
  return matchLoading(routes, location, runInContext, matchCraftRoutes);
}

/** {@link matchCraftRoutesAsync} for the router, which calls no function. */
export function ɵmatchCraftRoutesAsync(
  routes: unknown,
  location: CraftLocation,
  runInContext: <T>(load: () => T) => T,
): Promise<CraftMatch | null> {
  return matchLoading(routes, location, runInContext, ɵmatchCraftRoutes);
}

async function matchLoading(
  routes: unknown,
  location: CraftLocation,
  runInContext: <T>(load: () => T) => T,
  matchRoutes: typeof matchCraftRoutes,
): Promise<CraftMatch | null> {
  if (!Array.isArray(routes)) {
    return null;
  }
  const compiled = routes as CraftCompiledRoute[];
  let current: CraftLocation = {
    ...location,
    pathname: location.pathname || '/',
  };

  for (;;) {
    const match = matchRoutes(compiled, current);
    const pending = findUnresolvedLoadChildrenRoute(
      compiled,
      splitPath((match ?? current).pathname || '/'),
    );
    if (!pending) {
      return match;
    }
    await ensureChildrenLoaded(pending, runInContext);
    if (match) {
      current = {
        pathname: match.pathname,
        search: match.search,
        hash: match.hash,
      };
    }
  }
}

export function buildPathFromTemplate(
  template: string,
  params?: Record<string, string>,
): string {
  if (template === '' || template === '/') {
    return '/';
  }
  const segments = template
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      if (!segment.startsWith(':')) {
        return encodeURI(decodeUrlPart(segment));
      }
      const name = paramName(segment);
      const value = params?.[name];
      if (value === undefined) {
        if (isOptionalParam(segment)) {
          return null;
        }
        throw new Error(
          `Missing route param "${name}" for route "${template}".`,
        );
      }
      return encodeURIComponent(value);
    });
  return `/${segments.filter((segment): segment is string => segment !== null).join('/')}`;
}

export function createUrlFromParts(
  pathname: string,
  queryParams?: Record<string, string | string[] | undefined> | null,
  fragment?: string | null,
): string {
  const search = serializeSearchParams(
    Object.fromEntries(
      Object.entries(queryParams ?? {}).filter(
        (entry): entry is [string, string | string[]] =>
          Array.isArray(entry[1]) ||
          (typeof entry[1] === 'string' && entry[1].length > 0),
      ),
    ),
  );
  const hash = fragment
    ? fragment.startsWith('#')
      ? fragment
      : `#${fragment}`
    : '';
  return `${pathname}${search}${hash}`;
}
