import {
  a,
  craftComponent,
  div,
  heading,
  main,
  p,
  span,
} from '@craft-ts/component';
import {
  CraftRouterLink,
  craftComputed,
  craftService,
  withProviders,
} from '@craft-ts/core';
import {
  orderIdPathParam,
  paidTotalQueryParams,
} from './order-confirmation-params';
import { euros } from './shop-format';

export const { ThanksView, provideThanksView } = craftService(
  { name: 'thanksView', providedIn: 'toProvide' },
  function* () {
    const orderId = yield* orderIdPathParam();
    const payment = yield* paidTotalQueryParams();
    yield* craftComputed('confirmationLabel', function* () {
      const reference = (yield* orderId()).slice(-5).toUpperCase();
      const { total } = yield* payment();
      return `Commande ${reference}${total ? ` · ${euros(total)}` : ''}. Elle vous attend au comptoir.`;
    });
  },
);

export const ThanksPage = craftComponent('EcommerceThanksPage', function* () {
  const { confirmationLabel } = yield* ThanksView();
  return main([
    div({ class: 'empty-state success' }, [
      span({ class: 'empty-emoji', 'aria-hidden': 'true' }, '🎉'),
      span({ class: 'eyebrow' }, 'Merci pour votre commande'),
      heading({ class: 'page-title' }, 'C’est tout bon !'),
      p({ class: 'lead' }, confirmationLabel),
      a('confirmation-shop', { class: 'button' }, 'Revenir à la boutique').pipe(
        CraftRouterLink({ to: 'catalogue' }),
      ),
    ]),
  ]);
}).pipe(withProviders(() => [provideThanksView()]));
