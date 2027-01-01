// Where a redirection leads, for the router: a guard's and a `redirectTo`'s.
import {
  decodeUrlPart,
  parseUrl,
  toCraftRouterUrl,
  type CraftCompiledRoute,
  type CraftRedirectFollow,
} from './host/craft-router-runtime';

/** What `pushState` throws at an address it does not write. */
export const isHistoryRefusal = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'name' in error &&
  error.name === 'SecurityError';

/**
 * `target` as `new URL` reads it, and a browser with it: without the spaces and
 * controls at its ends, nor any tab or line break.
 */
export const asAddress = (target: string): string =>
  target.replace(/^[^!-\uffff]+|[^!-\uffff]+$/g, '').replace(/[\t\n\r]/g, '');

/**
 * An absolute `target` read against the address the application is
 * served from, `null` for one relative to it, or why the router cannot go there.
 */
export function readAbsoluteTarget(
  target: string,
  refused: string | null,
  base: string | null,
): URL | Error | null {
  const address = asAddress(target);
  if (!/^([a-z][a-z\d+.-]*:|[/\\]{2})/i.test(address)) return null;
  const cannot = (why: string): Error =>
    new Error(
      `[craft router] The redirection of "${refused}" to "${target}" ${why}. The router does not leave the application.`,
    );
  const served = base ? new URL(base) : null;
  let url: URL;
  try {
    // A host nothing has: only to read the address when ours is unknown.
    url = new URL(address, served ?? 'http://unknown.invalid');
  } catch {
    return cannot('is not an address the router can read: redirect to a path');
  }
  if (!served) {
    return cannot(
      'is an absolute address, and the server does not know the one it is served from: declare the address the application is served from with provideCraftPublicOrigin(), or redirect to a path',
    );
  }
  // `mailto:` and `blob:` have no host: they do not go to another one.
  if (url.hostname && url.hostname !== served.hostname) {
    return cannot(
      'goes to another host: redirect to a path of the application',
    );
  }
  // `pushState` refuses another scheme, another port and a user name.
  return url.protocol === served.protocol &&
    url.port === served.port &&
    !url.username &&
    !url.password
    ? url
    : cannot(
        'is not an address of the application: redirect to a path of the application',
      );
}

/** A redirection the browser's history did not write. */
export const historyRefusalError = (
  from: string | null,
  target: string,
  cause: unknown,
): Error =>
  new Error(
    `[craft router] The redirection of "${from}" to "${target}" was refused by the browser's history: redirect to a path of the application. The router does not leave the application.`,
    { cause },
  );

/**
 * Whether a `redirectTo` string names more than a path. Without slashes,
 * `user:42` is a path of the application, as a string without a leading slash is.
 */
export const namesAnAddress = (redirectTo: string): boolean =>
  /^([a-z][a-z\d+.-]*:\/\/|[/\\]{2}|(https?|mailto|tel|data|javascript|blob):)/i.test(
    asAddress(redirectTo),
  );

/** Whether a declared route spells `segment` where an address starts. */
function declaresSegment(
  routes: readonly CraftCompiledRoute[],
  segment: string,
): boolean {
  for (const route of routes) {
    const first: string = route.path.replace(/^\/+/, '').split('/', 1)[0] ?? '';
    if (
      first
        ? decodeUrlPart(first) === segment
        : route.children && declaresSegment(route.children, segment)
    ) {
      return true;
    }
  }
  return false;
}

type CraftRedirectRead = (target: string, from: string) => URL | Error | null;

/**
 * Reads a `redirectTo` that names an address, `null` for a path of the
 * application. Without `//`, `data:5` is the path of a route that declares it.
 */
export function redirectReader(
  routes: readonly CraftCompiledRoute[],
  base: () => string | null,
): CraftRedirectRead {
  return (target, from) => {
    if (!namesAnAddress(target)) return null;
    if (!/^([a-z][a-z\d+.-]*:\/\/|[/\\]{2})/i.test(asAddress(target))) {
      const path: string = parseUrl(`/${target}`).pathname;
      if (declaresSegment(routes, decodeUrlPart(path.split('/')[1] ?? ''))) {
        return null;
      }
    }
    return readAbsoluteTarget(target, from, base());
  };
}

/**
 * The address the router goes to for a `redirectTo`, `null` when it does not
 * leave for it. Behind a hash, the route is read where the history reads it.
 */
export function redirectFollower(
  read: CraftRedirectRead,
  useHashLocation: boolean,
): CraftRedirectFollow {
  return (target, from) => {
    const url: URL | Error | null = read(target, from);
    if (url === null) return target;
    if (url instanceof Error) return null;
    return useHashLocation && url.hash.startsWith('#/')
      ? toCraftRouterUrl(url.hash, true)
      : url.pathname + url.search + url.hash;
  };
}
