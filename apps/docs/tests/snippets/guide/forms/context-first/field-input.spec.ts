// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region field-input
import { craftComponent, div } from '@craft-ts/component';
import {
  craftService,
  insertForm,
  insertNoopTypingAnchor,
  insertSelectFormTree,
  state,
  withProviders,
} from '@craft-ts/core';
import { Note, Price } from './order-fields';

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
    expect(view.nativeElement.textContent).toBe('12gift');

    control.value = 'card';
    control.dispatchEvent(new Event('input', { bubbles: true }));
    await view.flush();

    expect(view.nativeElement.textContent).toBe('12card');
  });
});
