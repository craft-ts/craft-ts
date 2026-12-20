import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  li,
  pendingNode,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { withProviders } from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import {
  dispatchReceipt,
  dispatchRecentOrderButton,
} from './loading-orders-dispatch';
import {
  LoadingOrdersView,
  provideLoadingOrdersView,
} from './loading-orders.service';
import { orderUi as ui } from './loading-orders.style';

const skeletonRow = () => div({ class: ui.row }, div({ class: ui.skeleton }));

export const loadingOrders = craftComponent('loadingOrders', () =>
  section({ class: ui.panel }, [
    div({ class: ui.header }, [
      heading({ class: ui.title }, 'Commandes récentes'),
      div({ class: ui.headerStatus }, [
        asyncStateNode(LoadingOrdersView.recentOrders, {
          reloading: () => span({ class: ui.status }, 'Actualisation…'),
        }),
      ]),
      button(
        'refreshRecentOrders',
        {
          type: 'button',
          class: buttonUi.root,
          'data-variant': 'secondary',
          disabled: LoadingOrdersView.recentOrders.isLoading,
          click: LoadingOrdersView.recentOrders.refresh,
        },
        'Actualiser',
      ),
    ]),
    div({ class: ui.body }, [
      asyncStateNode(LoadingOrdersView.recentOrders, {
        loading: () =>
          div([
            div({ class: ui.row }, 'Chargement des commandes…'),
            skeletonRow(),
            skeletonRow(),
            skeletonRow(),
            skeletonRow(),
            skeletonRow(),
          ]),
      }),
      ul(
        { class: [ui.list, ui.cell] },
        forNode(
          LoadingOrdersView.recentOrders.settledValue,
          {
            track: (order) => order.id,
            empty: () => li({ class: ui.row }, 'Aucune commande'),
          },
          (order) =>
            li({ class: ui.row }, [
              div({ class: ui.customer }, [
                span({ class: ui.name }, function* () {
                  return (yield* order()).customer;
                }),
                span({ class: ui.detail }, function* () {
                  const item = yield* order();
                  return 'N° ' + item.id + ' · ' + item.city;
                }),
              ]),
              span({ class: ui.amount }, function* () {
                return (yield* order()).amount;
              }),
              div(
                { class: ui.action },
                ifNode(
                  'orderSent',
                  function* () {
                    return (yield* order()).sent;
                  },
                  () => span({ class: ui.sent }, 'Expédiée'),
                  () =>
                    ifNode(
                      'dispatchStarted',
                      function* () {
                        return (
                          (yield* LoadingOrdersView.dispatchOrder.select(
                            String((yield* order()).id),
                          )) !== undefined
                        );
                      },
                      () =>
                        dispatchReceipt({
                          orderId: function* () {
                            return (yield* order()).id;
                          },
                        }),
                      () =>
                        dispatchRecentOrderButton({
                          orderId: function* () {
                            return (yield* order()).id;
                          },
                        }),
                    ),
                ),
              ),
            ]),
        ),
      ).pipe(pendingNode()),
    ]),
  ]),
).pipe(withProviders(() => [provideLoadingOrdersView()]));
