// #region order-fields
import { craftComponent, div, input, p, type Input } from '@craft-ts/component';
import {
  type CraftField,
  CraftFieldDirective,
  type CraftFieldTree,
  type YieldableReactiveProperties,
} from '@craft-ts/core';

// 1. A selected field: its members are called directly.
export const Price = craftComponent(
  'Price',
  (inputs: { readonly field: Input<CraftField<number>> }) =>
    p(function* () {
      return (yield* inputs.field()).value();
    }),
);

// 2. A field read from the form: its members are read with `yield*`.
export const Note = craftComponent(
  'Note',
  function* (inputs: {
    readonly field: Input<YieldableReactiveProperties<CraftFieldTree<string>>>;
  }) {
    const field = yield* inputs.field();
    return div([
      input('note', { type: 'text' }).pipe(CraftFieldDirective(field)),
      p(field.value),
    ]);
  },
);
// #endregion order-fields
