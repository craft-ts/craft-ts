// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region field-input
import { craftComponent, div, input, p, type Input } from '@craft-ts/component';
import {
  type CraftField,
  CraftFieldDirective,
  type CraftFieldTree,
  craftService,
  insertForm,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
  withProviders,
  type YieldableReactiveProperties,
} from '@craft-ts/core';

const { Order, provideOrder } = craftService(
  { name: 'Order', providedIn: 'toProvide' },
  function* () {
    yield* state(
      'draft',
      { price: 12, note: 'gift' },
      insertForm(insertSelectFormTree('price', insertNoopTypingAnchor)),
    );
  },
);

// 1. A selected field: its members are called directly.
const Price = craftComponent(
  'Price',
  (inputs: { readonly field: Input<CraftField<number>> }) =>
    p(function* () {
      return `Price: ${(yield* inputs.field()).value().toFixed(2)}`;
    }),
);

// 2. A field read from the form: its members are read with `yield*`.
const Note = craftComponent(
  'Note',
  function* (inputs: {
    readonly field: Input<YieldableReactiveProperties<CraftFieldTree<string>>>;
  }) {
    const field = yield* inputs.field();
    return div([
      input('note', { type: 'text' }).pipe(CraftFieldDirective(field)),
      p(function* () {
        return `Note: ${yield* field.value()}`;
      }),
    ]);
  },
);

const OrderForm = craftComponent('OrderForm', () =>
  div([
    Price({ field: Order.draft.form.selectPrice }),
    Note({ field: Order.draft.form.note }),
  ]),
).pipe(withProviders(() => [provideOrder()]));
// #endregion field-input

describe('guide/forms/index.md #field-input', () => {
  it('shows and writes the field in both forms', async () => {
    const view = await renderCraftComponent(OrderForm, {});
    await view.flush();
    const control = view.nativeElement.querySelector('input')!;
    expect(control.value).toBe('gift');

    control.value = 'card';
    control.dispatchEvent(new Event('input', { bubbles: true }));
    await view.flush();

    expect(view.nativeElement.textContent).toBe('Price: 12.00Note: card');
  });
});
