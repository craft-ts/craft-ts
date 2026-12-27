import type { CraftRouteMeta } from './craft-route-meta';
import type {
  CraftCompiledRoute,
  CraftMatch,
} from './host/craft-router-runtime';

/**
 * What the steps of a route read of the address, one entry per name (`*` for a
 * whole bag). A guard answers for the address it read: once that part changes,
 * its answer is out of date and the route has to be checked again.
 */
export type CraftRouteReads = Set<string>;

const URL_READ = 'url';

/** The address, without the fragment: it never says whether a page is allowed. */
export function addressOf(match: CraftMatch): string {
  return `${match.pathname}${match.search}`;
}

/** The `params` and `queryParams` a step receives, noting in `reads` what it takes from them. */
export function trackReads(
  match: CraftMatch,
  reads: CraftRouteReads,
): Pick<CraftMatch, 'params' | 'queryParams'> {
  return {
    params: trackBag(match.params, 'params', reads),
    queryParams: trackBag(match.queryParams, 'queryParams', reads),
  };
}

export function trackUrlRead(reads: CraftRouteReads): void {
  reads.add(URL_READ);
}

function trackBag<Bag extends object>(
  bag: Bag,
  name: string,
  reads: CraftRouteReads,
): Bag {
  const note = (key: string | symbol) => {
    if (typeof key === 'string') reads.add(`${name}.${key}`);
  };
  return new Proxy(bag, {
    get(target, key) {
      note(key);
      return Reflect.get(target, key);
    },
    has(target, key) {
      note(key);
      return Reflect.has(target, key);
    },
    getOwnPropertyDescriptor(target, key) {
      note(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    ownKeys(target) {
      note('*');
      return Reflect.ownKeys(target);
    },
  });
}

/**
 * Whether the steps of `route` have to run again for `next`: when a path param
 * of the route or of a route above it changed, or anything its steps read.
 */
export function mustReplay(
  { route, meta }: { route: CraftCompiledRoute; meta: CraftRouteMeta | null },
  reads: CraftRouteReads,
  current: CraftMatch,
  next: CraftMatch,
): boolean {
  if (!meta) return false;
  if (!meta.guard && !meta.holdUntil && (!meta.match || meta.parsesOnly)) {
    return false;
  }
  // A param of a route below, left or about to be entered, is not this one's.
  const below = new Set(
    [current, next].flatMap(({ routes }) => {
      const index = routes.indexOf(route);
      return index < 0
        ? []
        : routes
            .slice(index + 1)
            .flatMap(({ path }) => paramNamesForPath(path));
    }),
  );
  const own = new Set(paramNamesForPath(route.path));
  const names = Object.keys({ ...current.params, ...next.params });
  return (
    names.some(
      (name) =>
        (own.has(name) || !below.has(name)) &&
        current.params[name] !== next.params[name],
    ) || [...reads].some((read) => readOf(current, read) !== readOf(next, read))
  );
}

function readOf(match: CraftMatch, read: string): string | undefined {
  if (read === URL_READ) return addressOf(match);
  const dot = read.indexOf('.');
  const bag = read.slice(0, dot) as 'params' | 'queryParams';
  const key = read.slice(dot + 1);
  return JSON.stringify(key === '*' ? match[bag] : match[bag][key]);
}

export function paramNamesForPath(path: string): string[] {
  if (!path || path === '**') {
    return [];
  }
  return path
    .split('/')
    .filter((segment) => segment.startsWith(':'))
    .map((segment) => segment.slice(1).replace(/\?$/, ''));
}
