import { craftNodeDirective } from '@craft-ts/core';

/**
 * Ferme un `<dialog>` avant qu'il ne quitte le document : le navigateur ne rend
 * le focus au déclencheur que sur `close()`, pas sur un simple retrait.
 */
export const closeOnRemove = craftNodeDirective<Record<string, never>>(
  'closeOnRemove',
  [],
  ({ element }) =>
    () => {
      if (element instanceof HTMLDialogElement && element.open)
        element.close?.();
    },
);
