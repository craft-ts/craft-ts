import type { CraftExceptionComponentInput } from '../craft-route-exceptions';

export type CraftLocation = {
  pathname: string;
  search: string;
  hash: string;
};

/**
 * Makes again a Back or Forward that was refused: same entry, no new one.
 * `arriving` runs once the browser is there, before the listeners. Answers
 * whether it got there. `null`, or a call to `missed` (possibly before it
 * returns), means the move cannot be made again: navigate to the address.
 */
export type ɵCraftReplay = (
  arriving: () => void,
  missed: () => void,
) => Promise<boolean> | null;

/** What an interceptor is given for a move it may make again later. */
export type ɵCraftRefusedLocation = CraftLocation & {
  readonly ɵreplay?: ɵCraftReplay;
};

/** The last refused move: gone once another entry is written over it. */
type RefusedMove = { index: number; url: string; gone: boolean };

/** A refused move being made again, waiting for the browser. */
type Replay = {
  readonly index: number;
  readonly arriving: () => void;
  readonly missed: () => void;
  readonly done: (arrived: boolean) => void;
  /** What a listener of the arrival threw. */
  readonly fail: (error: unknown) => void;
  timer: number;
  /** The application asked for another page since. */
  superseded?: boolean;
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
   * Goes back one entry when the one before belongs to the application, and
   * says whether it did. Asked again before the browser has moved, it does not
   * go further back, and says `true`.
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
// How long a traversal asked by the application is waited for. The browser says
// nothing when it does not move.
const BACK_TIMEOUT_MS = 1000;
// A move made again is waited for in two turns: when a busy page lets the first
// one run late, an arrival already queued is still delivered before the second.
const REPLAY_TIMEOUT_MS = 750;
const REPLAY_GRACE_MS = 250;

function withHistoryIndex(state: unknown, index: number | undefined): unknown {
  if (index === undefined) return state;
  if (state === null) return { [HISTORY_INDEX_KEY]: index };
  if (Object.getPrototypeOf(state) === Object.prototype) {
    return Object.assign({}, state, { [HISTORY_INDEX_KEY]: index });
  }
  return { [HISTORY_STATE_KEY]: state, [HISTORY_INDEX_KEY]: index };
}

function readHistoryState(raw: unknown): {
  state: unknown;
  index: number | undefined;
} {
  if (typeof raw !== 'object' || raw === null || !(HISTORY_INDEX_KEY in raw)) {
    return { state: raw ?? null, index: undefined };
  }
  const { [HISTORY_INDEX_KEY]: index, ...rest }: Record<string, unknown> =
    Object.fromEntries(Object.entries(raw));
  const state =
    HISTORY_STATE_KEY in rest
      ? rest[HISTORY_STATE_KEY]
      : Object.keys(rest).length
        ? rest
        : null;
  return {
    state,
    index: typeof index === 'number' ? index : undefined,
  };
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
  let { state: currentState, index: currentIndex } = readHistoryState(
    win.history.state,
  );
  // Set while a refused move is being undone: the index being traversed back
  // to, and the writes waiting for the browser to be there.
  let restoring: number | undefined;
  let waiting: Array<() => void> = [];
  const restored = (): void => {
    restoring = undefined;
    const writes = waiting;
    waiting = [];
    for (const apply of writes) {
      try {
        apply();
      } catch (error) {
        // Whoever asked for it is gone: report it, and write the next ones.
        win.setTimeout(() => {
          throw error;
        });
      }
    }
  };

  // Set while the Back the application asked for has not landed: the browser
  // counts a second one from there, and would go two pages back.
  let leaving: number | undefined;
  const landed = (): void => {
    win.clearTimeout(leaving);
    leaving = undefined;
  };

  let refusedMove: RefusedMove | undefined;
  // A replay is a traversal `restoring` waits for, like the undoing of a refused
  // move: once started, `restoring` is its entry.
  let replaying: Replay | undefined;
  // In hash mode, the address of an arrival that is not to be followed.
  let ignored: string | undefined;
  const endReplay = (arrived: boolean): void => {
    win.clearTimeout(replaying?.timer);
    replaying?.done(arrived);
    replaying = undefined;
  };
  // The browser did not make the move: unless another page was asked since,
  // `proceed()` navigates to the address.
  const missReplay = (): void => {
    const replay = replaying;
    if (!replay) return;
    replaying = undefined;
    win.clearTimeout(replay.timer);
    if (restoring === replay.index) restored();
    if (!replay.superseded) replay.missed();
    replay.done(!!replay.superseded);
  };
  const startReplay = (): void => {
    if (!replaying || currentIndex === undefined) return;
    // An entry added behind the back of the router: counted from there, the
    // traversal would stop short.
    if (readHistoryState(win.history.state).index !== currentIndex) {
      missReplay();
      return;
    }
    restoring = replaying.index;
    win.history.go(replaying.index - currentIndex);
  };
  // The application asks for another page: it wins over the replay. Not started
  // yet, the replay is dropped; on its way, only its position is taken.
  const supersede = (): void => {
    if (!replaying) return;
    if (restoring === replaying.index) replaying.superseded = true;
    else endReplay(true);
  };
  const gaveUp = Promise.resolve(false);
  const alreadyThere = Promise.resolve(true);
  const replayOf =
    (move: RefusedMove): ɵCraftReplay =>
    (arriving, missed) => {
      if (disposed) return gaveUp;
      // While writes or a Back are pending, it is navigated to like any page.
      if (move.gone || currentIndex === undefined) return null;
      if (waiting.length || leaving !== undefined) return null;
      // The visitor went there in the meantime: `go(0)` would reload.
      if (currentIndex === move.index) {
        return serializeLocation(current) === move.url ? alreadyThere : null;
      }
      endReplay(false);
      return new Promise<boolean>((done, fail) => {
        replaying = {
          index: move.index,
          arriving,
          missed,
          done,
          fail,
          timer: win.setTimeout(() => {
            if (replaying) {
              replaying.timer = win.setTimeout(missReplay, REPLAY_GRACE_MS);
            }
          }, REPLAY_TIMEOUT_MS),
        };
        // Otherwise it starts once the refused move is undone.
        if (restoring === undefined) startReplay();
      });
    };
  // The move the interceptors have just agreed to: they are not asked again.
  const land = (replay: Replay, index: number, state: unknown): void => {
    win.clearTimeout(replay.timer);
    replaying = undefined;
    // Read before the writes: they go on this entry.
    currentIndex = index;
    const next = readWindowLocation(win, useHashLocation);
    if (replay.superseded) {
      ignored = serializeLocation(next);
      restored();
      replay.done(true);
      return;
    }
    current = next;
    currentState = state;
    restored();
    try {
      replay.arriving();
      notify('browser');
      replay.done(true);
    } catch (error) {
      replay.fail(error);
    }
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
    if (delta) restoring = currentIndex;
    const move: RefusedMove | undefined =
      delta && index !== undefined
        ? { index, url: serializeLocation(next), gone: false }
        : undefined;
    const asked: ɵCraftRefusedLocation = move
      ? { ...next, ɵreplay: replayOf(move) }
      : next;
    let refused = false;
    try {
      for (const allow of interceptors) refused = !allow(asked) || refused;
    } catch (error) {
      // The browser stays where it is: nothing is on its way any more.
      if (delta) {
        currentIndex = index;
        restored();
      }
      throw error;
    }
    if (refused) refusedMove = move;
    if (!refused) {
      if (delta) restored();
    } else if (delta) {
      win.history.go(delta);
    } else {
      // An entry the router did not write has no known position.
      win.history.pushState(
        withHistoryIndex(currentState, currentIndex),
        '',
        toExternalCraftRouterUrl(serializeLocation(current), useHashLocation),
      );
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
      // A push drops the entries ahead.
      if (refusedMove && refusedMove.index >= currentIndex) {
        refusedMove.gone = true;
      }
    } else {
      win.history.replaceState(
        withHistoryIndex(state, currentIndex),
        '',
        toExternalCraftRouterUrl(url, useHashLocation),
      );
      if (refusedMove && refusedMove.index === currentIndex) {
        refusedMove.gone = true;
      }
    }
  };

  const write = (
    mode: 'push' | 'replace',
    url: string,
    state: unknown,
  ): void => {
    const nextState = state === undefined ? null : state;
    landed();
    supersede();
    if (restoring === undefined) {
      writeEntry(mode, url, nextState);
      current = readWindowLocation(win, useHashLocation);
    } else {
      // The application moves now, the address once the browser is back.
      waiting.push(() => writeEntry(mode, url, nextState));
      current = parseUrl(url);
    }
    // Once written: a refused write leaves nothing behind.
    currentState = nextState;
    notify('programmatic');
  };

  const onPopState = (event: PopStateEvent): void => {
    landed();
    ignored = undefined;
    const arrived = readHistoryState(event.state ?? win.history.state);
    if (restoring !== undefined) {
      const expected = arrived.index === restoring;
      if (replaying?.index === restoring) {
        if (expected) {
          land(replaying, restoring, arrived.state);
          return;
        }
        // An anchor followed meanwhile: the browser still goes back.
        if (arrived.index === undefined && restoring < (currentIndex ?? 0)) {
          return;
        }
        // Still on the entry it left, or on one the router did not write.
        if (arrived.index === undefined || arrived.index === currentIndex) {
          missReplay();
          return;
        }
      }
      if (!expected) {
        endReplay(false);
        // The application already shows what was asked for last: it is written
        // on the entry the browser is on, not on the one it was expected on.
        if (waiting.length) {
          currentIndex = arrived.index ?? currentIndex;
          restored();
          return;
        }
      }
      restored();
      // Back where the user was: nothing moved for the application.
      if (expected) {
        startReplay();
        return;
      }
    }
    if (!allowed(readWindowLocation(win, useHashLocation))) return;
    current = readWindowLocation(win, useHashLocation);
    ({ state: currentState, index: currentIndex } = arrived);
    notify('browser');
  };
  win.addEventListener('popstate', onPopState);
  const onHashChange = (): void => {
    // Fired for the refused move itself while it is being undone.
    if (restoring !== undefined) return;
    const next = readWindowLocation(win, useHashLocation);
    const address = serializeLocation(next);
    if (address === ignored || address === serializeLocation(current)) return;
    if (!allowed(next)) return;
    current = next;
    ({ state: currentState, index: currentIndex } = readHistoryState(
      win.history.state,
    ));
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
      landed();
      supersede();
      currentState = state === undefined ? null : state;
      current = parseUrl(url);
      notify('programmatic');
    },
    back() {
      // The index is written by the router: above 0, the entry before is its own.
      if (!currentIndex) return false;
      // Already on the way, by `back()` or by a replay.
      if (leaving !== undefined || replaying) return true;
      leaving = win.setTimeout(landed, BACK_TIMEOUT_MS);
      win.history.back();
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
      landed();
      endReplay(false);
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
  /** Reads where a `redirectTo` string leads. */
  follow?: CraftRedirectFollow,
): CraftMatch | null {
  return matchFollowing(
    routes,
    location,
    stringRedirectTarget,
    onCycle,
    follow,
  );
}

/**
 * The path a `redirectTo` string stands for, told the address it leaves, or
 * `null` when it leads out of the application: then there is no match.
 */
export type CraftRedirectFollow = (
  target: string,
  from: string,
) => string | null;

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
  follow?: CraftRedirectFollow,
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
    const path = follow ? follow(redirectUrl, key) : redirectUrl;
    if (path === null) return null;
    current = parseUrl(resolveRedirectUrl(path, match));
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
  follow?: CraftRedirectFollow,
): Promise<CraftMatch | null> {
  return matchLoading(routes, location, runInContext, (loaded, address) =>
    ɵmatchCraftRoutes(loaded, address, undefined, follow),
  );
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
