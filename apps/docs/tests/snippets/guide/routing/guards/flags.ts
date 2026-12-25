// #region flags
import { craftService, state } from '@craft-ts/core';

export const { Flags } = craftService(
  { name: 'Flags', providedIn: 'global' },
  function* () {
    yield* state('enabled', { beta: false } as Record<string, boolean>);
  },
);
// #endregion flags
