/**
 * Atomic classes conditioned on a state of the element itself, for the sheets
 * computed at build time.
 *
 * Empty as published. The build plugin replaces this module; the reader in
 * `atom-registry.ts` consults it together with the registry. A file of its own
 * so that an application without the replay tools does not carry this table.
 */
import type { SelfState } from './atom-registry.ts';

export const prebuiltSelfStates: Readonly<
  Record<SelfState, readonly string[]>
> = { hover: [], focus: [], active: [] };
