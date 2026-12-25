// #region sheet
import { asyncSlot, craftStyles, unit } from '@craft-ts/style';

export const ui = craftStyles('lazySearch', {
  status: [asyncSlot.reserved({ block: unit.rem(1.5) })],
});
// #endregion sheet
