// #region sheet
import { asyncSlot, craftStyles, unit } from '@craft-ts/style';

export const ui = craftStyles('tasks', {
  // The room the feedback takes, paid by the container.
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
});
// #endregion sheet
