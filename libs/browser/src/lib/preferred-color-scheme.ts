import type { NamedCraftPrimitiveGen } from '@craft-ts/core';
import type { ɵTrackedCraftComputed } from '@craft-ts/core/internal';
import { ɵcraftBrowserSource } from './browser-source';
import { ɵmediaChannel, ɵselectMatches } from './media-query';

export type CraftColorScheme = 'light' | 'dark';

/**
 * The color scheme the operating system asks for, followed live. Read-only.
 */
export function preferredColorScheme<const Name extends string>(
  name: Name,
  options: Readonly<{ server: CraftColorScheme }>,
): NamedCraftPrimitiveGen<
  Name,
  ɵTrackedCraftComputed<Name, CraftColorScheme, never>
> {
  return ɵcraftBrowserSource<Name, CraftColorScheme>(name, {
    server: options.server,
    channel: ɵmediaChannel('(prefers-color-scheme: dark)'),
    select: (data) => {
      const dark = ɵselectMatches(data);
      return dark === undefined ? undefined : dark ? 'dark' : 'light';
    },
  });
}
