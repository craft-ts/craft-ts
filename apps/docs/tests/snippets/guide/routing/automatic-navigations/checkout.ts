import { button, craftComponent, main } from '@craft-ts/component';
import {
  craftComputed,
  craftMethod,
  craftService,
  mutation,
  query,
  state,
} from '@craft-ts/core';

// #region service
export const { Checkout, provideCheckout } = craftService(
  { name: 'Checkout', providedIn: 'toProvide' },
  function* () {
    const pay = yield* mutation('pay', {
      method: (amount: number) => amount,
      loader: async ({ params: amount }) => ({ orderId: `order-${amount}` }),
    });
    yield* craftComputed('paidOrderId', function* () {
      return (yield* pay.value())?.orderId;
    });
  },
);

export const PaymentPage = craftComponent('PaymentPage', () =>
  main([
    button(
      'pay',
      { type: 'button', click: () => Checkout.pay.mutate(42) },
      'Pay',
    ),
  ]),
);
// #endregion service

// #region autosave
export const { Draft, provideDraft } = craftService(
  { name: 'Draft', providedIn: 'toProvide' },
  function* () {
    const text = yield* state('text', '', function* ({ set }) {
      yield* craftMethod('write', (next: string) => set(next));
    });
    const save = yield* query('save', {
      // Nothing to save, no request.
      params: function* () {
        return (yield* text()) || undefined;
      },
      loader: async ({ params }) => ({ noteId: `note-${params.length}` }),
    });
    yield* craftComputed('savedId', function* () {
      return (yield* save.value())?.noteId;
    });
  },
);
// #endregion autosave

export const NewNotePage = craftComponent('NewNotePage', () =>
  main([
    button(
      'write',
      { type: 'button', click: () => Draft.text.write('Hello') },
      'Write',
    ),
  ]),
);
