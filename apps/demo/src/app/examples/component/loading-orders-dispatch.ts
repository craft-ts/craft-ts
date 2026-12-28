import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  pendingNode,
  span,
  type Input,
} from '@craft-ts/component';
import {
  craftComputed,
  craftService,
  withProviders,
  type CraftServiceInput,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { LoadingOrdersView } from './loading-orders.service';
import { orderUi as ui } from './loading-orders.style';

const { DispatchOrderButtonView, provideDispatchOrderButtonView } =
  craftService(
    { name: 'dispatchOrderButtonView', providedIn: 'toProvide' },
    function* (inputs: {
      readonly $provided: { readonly orderId: CraftServiceInput<number> };
    }) {
      yield* craftComputed('dispatchLabel', function* () {
        return `Expédier la commande ${yield* inputs.$provided.orderId()}`;
      });
    },
  );

// The tracked id is stable over the lifetime of this row. Its mutation has
// its own activity, error and receipt, independent of all other shipments.
export const dispatchRecentOrderButton = craftComponent(
  'dispatchRecentOrderButton',
  function* (inputs: { orderId: Input<number> }) {
    return button(
      'dispatchRecentOrder',
      {
        type: 'button',
        class: buttonUi.root,
        'data-variant': 'secondary',
        'aria-label': DispatchOrderButtonView.dispatchLabel,
        disabled: LoadingOrdersView.recentOrders.isLoading,
        click: function* () {
          yield* LoadingOrdersView.dispatchOrder.mutate(
            yield* inputs.orderId(),
          );
        },
      },
      'Expédier',
    );
  },
).pipe(
  withProviders(({ orderId }) => [provideDispatchOrderButtonView({ orderId })]),
);

export const dispatchReceipt = craftComponent(
  'dispatchReceipt',
  function* (inputs: { orderId: Input<number> }) {
    const id = yield* inputs.orderId();
    const entry = yield* LoadingOrdersView.dispatchOrder.selectOrCreate(
      String(id),
    );
    return div({ class: ui.receipt }, [
      asyncStateNode(entry, {
        idle: () => dispatchRecentOrderButton({ orderId: inputs.orderId }),
        // Optimistically project the new status only in this row. Until the
        // receipt arrives the underlying query keeps its confirmed snapshot.
        loading: () =>
          div({ class: ui.progress }, [
            span({ class: ui.sent }, 'Expédiée'),
            span({ class: ui.status }, 'Expédition en cours…'),
          ]),
        exception: {
          CARRIER_UNAVAILABLE: () =>
            div({ class: ui.progress }, [
              dispatchRecentOrderButton({ orderId: inputs.orderId }),
              div({ class: ui.error }, 'Transporteur indisponible. Réessayez.'),
            ]),
        },
      }),
      span({ class: ui.sent }, function* () {
        return (yield* entry.settledValue()).label;
      }).pipe(pendingNode()),
    ]);
  },
);
