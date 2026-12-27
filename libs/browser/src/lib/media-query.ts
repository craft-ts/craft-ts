import { isCraftDevMode, type NamedCraftPrimitiveGen } from '@craft-ts/core';
import type { ɵTrackedCraftComputed } from '@craft-ts/core/internal';
import type { CraftBrowserChannel } from './browser-source';
import { ɵcraftBrowserSource } from './browser-source';

/** @internal */
export function ɵmediaChannel(query: string): CraftBrowserChannel {
  return {
    key: `media:${query}`,
    record: true,
    open: (environment) => {
      const list = environment.matchMedia?.(query);
      if (!list) return null;
      if (list.media === 'not all' && query.trim() !== 'not all') {
        if (isCraftDevMode())
          console.warn(
            `Craft: the browser cannot parse the media query "${query}"; the server value is used.`,
          );
        return null;
      }
      return {
        read: () => ({ matches: list.matches }),
        subscribe: (onChange) => {
          list.addEventListener('change', onChange);
          return () => list.removeEventListener('change', onChange);
        },
      };
    },
  };
}

/** @internal */
export function ɵselectMatches(data: unknown): boolean | undefined {
  return typeof data === 'object' &&
    data !== null &&
    'matches' in data &&
    typeof data.matches === 'boolean'
    ? data.matches
    : undefined;
}

/**
 * Whether a CSS media query matches, followed live. Read-only.
 *
 * `server` is rendered on the server, during the first hydration pass, and
 * whenever the browser cannot answer (no `matchMedia`, unparsable query).
 *
 * ```ts
 * const isWide = yield* mediaQuery('isWide', '(min-width: 1024px)', {
 *   server: false,
 * });
 * ```
 */
export function mediaQuery<const Name extends string>(
  name: Name,
  query: string,
  options: Readonly<{ server: boolean }>,
): NamedCraftPrimitiveGen<Name, ɵTrackedCraftComputed<Name, boolean, never>> {
  return ɵcraftBrowserSource(name, {
    server: options.server,
    channel: ɵmediaChannel(query),
    select: ɵselectMatches,
  });
}
