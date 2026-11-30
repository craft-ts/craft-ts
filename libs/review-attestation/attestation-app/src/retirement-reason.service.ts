import { craftService, state, craftMethod } from '@craft-ts/core';
import {
  initialRetirementReason,
  isRetirementReason,
} from './devtool-view-state';

/** Why a removed subject is being retired, chosen once per card. */
export const { RetirementReasonChoice } = craftService(
  { name: 'RetirementReasonChoice', providedIn: 'global' },
  function* () {
    // `choose` takes the raw select value and no-ops on anything unexpected,
    // so a template's change handler stays a single yield with no local guard.
    yield* state(
      'retirementReason',
      initialRetirementReason(),
      function* ({ set }) {
        yield* craftMethod('choose', (value: string) => {
          if (isRetirementReason(value)) set(value);
        });
      },
    );
  },
);
