// @vitest-environment jsdom
import {
  type CraftField,
  type CraftFieldTree,
  craftService,
  insertForm,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
  withProviders,
  type YieldableReactiveProperties,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { craftComponent, div, p, type Input } from '../index';
import { renderCraftComponent } from './testing';

const PriceBox = craftComponent(
  'PriceBox',
  (inputs: { readonly field: Input<CraftField<number>> }) =>
    p(function* () {
      return ((yield* inputs.field()).value() * 2).toFixed(2);
    }),
);

const YieldedPriceBox = craftComponent(
  'YieldedPriceBox',
  (inputs: {
    readonly field: Input<YieldableReactiveProperties<CraftFieldTree<number>>>;
  }) =>
    p(function* () {
      const field = yield* inputs.field();
      return ((yield* field.value()) * 2).toFixed(2);
    }),
);

const { Order, provideOrder } = craftService(
  { name: 'Order', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'draft',
      { price: 12 },
      insertForm(insertSelectFormTree('price', insertNoopTypingAnchor)),
    );
  },
);

describe('a form field given to a component', () => {
  it('is refused when the component reads directly a field read with yield*', () => {
    // Its `value()` would be a generator there, and the price "NaN".
    // @ts-expect-error - the public view of a field is not a CraftField
    const refused = () => PriceBox({ field: Order.draft.form.price });
    expect(refused).toBeTypeOf('function');
  });

  it('is read directly through a declared selector', async () => {
    const App = craftComponent('SelectedPrice', () =>
      div([PriceBox({ field: Order.draft.form.selectPrice })]),
    ).pipe(withProviders(() => [provideOrder()]));
    const { nativeElement } = await renderCraftComponent(App, {});
    expect(nativeElement.textContent).toBe('24.00');
  });

  it('is read with yield* by a component that declares the public view', async () => {
    const App = craftComponent('YieldedPrice', () =>
      div([YieldedPriceBox({ field: Order.draft.form.price })]),
    ).pipe(withProviders(() => [provideOrder()]));
    const { nativeElement } = await renderCraftComponent(App, {});
    expect(nativeElement.textContent).toBe('24.00');
  });
});
