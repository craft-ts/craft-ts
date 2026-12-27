import type { NamedCraftPrimitiveGen } from '@craft-ts/core';
import type { ɵTrackedCraftComputed } from '@craft-ts/core/internal';
import { mediaQuery } from './media-query';

/**
 * Whether the operating system asks for less motion, followed live. Read-only.
 *
 * It can reveal a disability: it is never recorded in a debug session, so a
 * replay shows the `server` value.
 */
export function preferredReducedMotion<const Name extends string>(
  name: Name,
  options: Readonly<{ server: boolean }>,
): NamedCraftPrimitiveGen<Name, ɵTrackedCraftComputed<Name, boolean, never>> {
  return mediaQuery(name, '(prefers-reduced-motion: reduce)', options);
}
