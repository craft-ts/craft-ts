/**
 * Placements of the `asyncSlot` classes whose sheet was computed at build time.
 *
 * Empty as published. Such a sheet registers no atom in the browser, so the
 * build plugin replaces this module with what those atoms would have said; the
 * reader in `atom-registry.ts` consults both.
 */
import type { AsyncSlotPlacement } from './atom-registry.ts';

export const prebuiltAsyncSlots: readonly (readonly [
  className: string,
  placement: AsyncSlotPlacement,
])[] = [];
