import { asyncSlot, craftStyles, unit } from '@craft-ts/style';

export const ui = craftStyles('profile', {
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
});
