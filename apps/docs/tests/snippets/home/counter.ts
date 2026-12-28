// The first example of the CraftTS home page: state that stays in a component.
// #region home-counter
import { button, craftComponent, div, p } from '@craft-ts/component';
import { craftMethod, state } from '@craft-ts/core';

export const Counter = craftComponent('Counter', function* () {
  const count = yield* state('count', 0, function* ({ update }) {
    yield* craftMethod('add', () => update((value) => value + 1));
  });

  return div([
    p(count),
    button('add', { type: 'button', click: count.add }, 'Add one'),
  ]);
});
// #endregion home-counter
