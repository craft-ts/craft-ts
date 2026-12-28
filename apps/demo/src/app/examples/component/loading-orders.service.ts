import {
  craftComputed,
  craftException,
  craftGen,
  craftMethod,
  craftService,
  craftSleep,
  insertQueryPipe,
  insertReactOnMutation,
  mutation,
  query,
} from '@craft-ts/core';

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
    // oxlint-disable-next-line craft-ts/prefer-insert-entity-cache -- Only this panel reads the simulated orders.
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
        function* ({ reload, resource }) {
          yield* craftMethod('refresh', () => reload());
          yield* craftComputed('orderRows', function* () {
            return (yield* resource.settledValue()).map((order) => ({
              ...order,
              detailLabel: `N° ${order.id} · ${order.city}`,
            }));
          });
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
