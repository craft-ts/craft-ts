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
  type Input,
  ul,
} from '@craft-ts/component';
import {
  craftException,
  craftGen,
  craftMethod,
  craftService,
  craftSleep,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
  withProviders,
} from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import { orderUi as ui } from './loading-orders.style';

const orders = [
  { id: 4821, customer: 'Nina Morel', city: 'Lyon', amount: '148,00 €' },
  { id: 4820, customer: 'Idriss Bensaïd', city: 'Lille', amount: '92,50 €' },
  { id: 4819, customer: 'Emma Vidal', city: 'Nantes', amount: '215,00 €' },
  { id: 4818, customer: 'Louis Robin', city: 'Paris', amount: '67,00 €' },
  { id: 4817, customer: 'Alba Martin', city: 'Bordeaux', amount: '134,90 €' },
];

export const { LoadingOrdersView, provideLoadingOrdersView } = craftService(
  { name: 'loadingOrdersView', providedIn: 'toProvide' },
  function* () {
    // This simulated server lives only as long as this instance of the demo.
    const shipped = new Set([4819, 4817]);
    let firstAttempt = true;
    const snapshot = () =>
      orders.map((order) => ({ ...order, sent: shipped.has(order.id) }));
    const dispatchOrder = yield* mutation('dispatchOrder', {
      method: (id: number) => ({ id }),
      identifier: ({ id }) => String(id),
      loader: craftGen(function* ({ params: { id } }) {
        yield* craftSleep(900);
        if (id === 4821 && firstAttempt) {
          firstAttempt = false;
          return craftException({ _tag: 'CARRIER_UNAVAILABLE' });
        }
        shipped.add(id);
        return { id, label: 'Expédiée' };
      }),
    });
    // eslint-disable-next-line craft-ts/prefer-insert-entity-cache -- Only this panel reads the simulated orders.
    yield* query(
      'recentOrders',
      {
        params: () => true,
        preservePreviousValue: () => true,
        loader: function* () {
          yield* craftSleep(900);
          return snapshot();
        },
      },
      insertQueryPipe(
        function* ({ reload }) {
          yield* craftMethod('refresh', () => reload());
        },
        insertReactOnMutation(dispatchOrder, {
          filter: () => true,
          update: ({ queryResource, mutationValue }) =>
            (queryResource.value() ?? []).map((order) =>
              order.id === mutationValue.id ? { ...order, sent: true } : order,
            ),
        }),
      ),
    );
  },
);

// The tracked id is stable over the lifetime of this row. Its mutation has
// its own activity, error and receipt, independent of all other shipments.
const send = (orderId: () => Generator<unknown, number>) =>
  button(
    'dispatchRecentOrder',
    {
      type: 'button',
      class: buttonUi.root,
      'data-variant': 'secondary',
      'aria-label': function* () {
        return 'Expédier la commande ' + (yield* orderId());
      },
      disabled: LoadingOrdersView.recentOrders.isLoading,
      click: function* () {
        yield* LoadingOrdersView.dispatchOrder.mutate(yield* orderId());
      },
    },
    'Expédier',
  );

const dispatchReceipt = craftComponent(
  'dispatchReceipt',
  function* (inputs: { orderId: Input<number> }) {
    const id = yield* inputs.orderId();
    const entry = yield* LoadingOrdersView.dispatchOrder.selectOrCreate(
      String(id),
    );
    return div({ class: ui.receipt }, [
      asyncStateNode(entry, {
        idle: () => send(inputs.orderId),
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
              send(inputs.orderId),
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
                        send(function* () {
                          return (yield* order()).id;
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
