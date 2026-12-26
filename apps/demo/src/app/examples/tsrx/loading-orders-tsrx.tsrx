// Copie de `../component/loading-orders.ts` écrite en `.tsrx`.
import { asyncStateNode, craftComponent, pendingNode } from '@craft-ts/component';
import { withProviders } from '@craft-ts/core';
import { buttonUi } from '@craft-ts/ui/style';
import {
  dispatchReceipt,
  dispatchRecentOrderButton,
} from '../component/loading-orders-dispatch';
import {
  LoadingOrdersView,
  provideLoadingOrdersView,
} from '../component/loading-orders.service';
import { orderUi as ui } from '../component/loading-orders.style';

const skeletonRow = () => <div class={ui.row}><div class={ui.skeleton} /></div>;

// Un autre nom que l'original : deux composants ne peuvent pas partager le leur.
export const loadingOrdersTsrx = craftComponent('loadingOrdersTsrx', function* () {
  return <section class={ui.panel}>
    <div class={ui.header}>
      <heading class={ui.title}>Commandes récentes</heading>
      <div class={ui.headerStatus}>
        <>
          {asyncStateNode(LoadingOrdersView.recentOrders, {
            reloading: () => <span class={ui.status}>Actualisation…</span>,
          })}
        </>
      </div>
      <button
        node="refreshRecentOrders"
        type="button"
        class={buttonUi.root}
        data-variant="secondary"
        disabled={LoadingOrdersView.recentOrders.isLoading}
        click={LoadingOrdersView.recentOrders.refresh}
      >
        Actualiser
      </button>
    </div>
    <div class={ui.body}>
      {asyncStateNode(LoadingOrdersView.recentOrders, {
        loading: () =>
          <div>
            <div class={ui.row}>Chargement des commandes…</div>
            {skeletonRow()}
            {skeletonRow()}
            {skeletonRow()}
            {skeletonRow()}
            {skeletonRow()}
          </div>,
      })}
      <ul class={[ui.list, ui.cell]} use={pendingNode()}>
        @for (const order of LoadingOrdersView.recentOrders.settledValue; key order.id) {
          <li class={ui.row}>
            <div class={ui.customer}>
              <span class={ui.name}>{(yield* order()).customer}</span>
              <span class={ui.detail}>
                {function* () {
                  const item = yield* order();
                  return 'N° ' + item.id + ' · ' + item.city;
                }}
              </span>
            </div>
            <span class={ui.amount}>{(yield* order()).amount}</span>
            <div class={ui.action}>
              @if ('orderSent', (yield* order()).sent) {
                <span class={ui.sent}>Expédiée</span>
              } @else if (
                'dispatchStarted',
                (yield* LoadingOrdersView.dispatchOrder.select(
                  String((yield* order()).id),
                )) !== undefined
              ) {
                <dispatchReceipt
                  orderId={(yield* order()).id}
                />
              } @else {
                <dispatchRecentOrderButton
                  orderId={(yield* order()).id}
                />
              }
            </div>
          </li>
        } @empty {
          <li class={ui.row}>Aucune commande</li>
        }
      </ul>
    </div>
  </section>;
}).pipe(withProviders(() => [provideLoadingOrdersView()]));

export default loadingOrdersTsrx;
