import {
  a,
  aside,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  li,
  main,
  p,
  span,
  strong,
  ul,
} from '@craft-ts/component';
import {
  withProviders,
  CraftRouterLink,
  craftComputed,
  craftService,
  deepYieldable,
} from '@craft-ts/core';
import { euros, failureOf, lineKey } from './shop-format';
import { Cart, PromoClock } from './shop-state';
import { pricingOf } from './pricing';
import { StorefrontView } from './storefront-view';

export const { CheckoutPageView, provideCheckoutPageView } = craftService(
  { name: 'checkoutPageView', providedIn: 'toProvide' },
  function* () {
    const { storeQuery, placeOrderProcess } = yield* StorefrontView();
    const cart = yield* Cart();
    const { promoNow } = yield* PromoClock();
    const pricing = pricingOf(
      storeQuery.promotion,
      storeQuery.products,
      promoNow,
    );
    yield* craftComputed('checkoutLines', function* () {
      const lines = yield* cart.cartLines();
      const products = yield* storeQuery.products();
      const result = [];
      for (const line of lines) {
        const product = products.find((item) => item.id === line.productId);
        const unitPrice = product ? yield* pricing.price(product) : 0;
        result.push({
          line,
          nameLabel: `${line.quantity} × ${product?.name ?? 'Produit retiré'}`,
          totalLabel: euros(unitPrice * line.quantity),
        });
      }
      return result;
    });
    yield* craftComputed('totalLabel', function* () {
      return euros(yield* pricing.total(yield* cart.cartLines()));
    });
    yield* craftComputed('confirmDisabled', function* () {
      return (
        (yield* placeOrderProcess.isLoading()) ||
        (yield* cart.cartCount()) === 0
      );
    });
    yield* craftComputed('confirmLabel', function* () {
      return (yield* placeOrderProcess.isLoading())
        ? 'Validation…'
        : 'Confirmer la commande';
    });
    yield* craftComputed('failureLabel', function* () {
      return (
        failureOf(yield* placeOrderProcess.exception())?.message ??
        'La commande n’a pas pu être validée. Vérifiez le stock et réessayez.'
      );
    });
  },
);

export const CheckoutPage = craftComponent(
  'EcommerceCheckoutPage',
  function* () {
    const { placeOrderProcess } = yield* StorefrontView();
    const cart = yield* Cart();
    const checkout = yield* CheckoutPageView();
    const checkoutLines = deepYieldable(checkout.checkoutLines);
    return main([
      span({ class: 'eyebrow' }, 'Paiement fictif'),
      heading({ class: 'page-title' }, 'On y est presque'),
      p(
        { class: 'subtitle' },
        'Aucune donnée bancaire n’est demandée. Le stock est revérifié au moment de confirmer.',
      ),
      div({ class: 'cart-layout' }, [
        div({ class: 'panel' }, [
          heading({ level: 2, class: 'summary-title' }, 'Retrait au comptoir'),
          p(
            { class: 'muted' },
            'atelier. · 12 rue des Lilas · ouvert de 7 h à 19 h. Votre commande est prête en 15 minutes.',
          ),
          ul(
            { class: 'checkout-lines' },
            forNode(
              checkoutLines,
              {
                track: (line) => lineKey(line.line),
                empty: () => li({ class: 'muted' }, 'Votre panier est vide.'),
              },
              (line) =>
                li([
                  span(line.nameLabel),
                  span({ class: 'price' }, line.totalLabel),
                ]),
            ),
          ),
        ]),
        aside({ class: 'summary' }, [
          div({ class: 'summary-total' }, [
            span('À régler au comptoir'),
            strong(checkout.totalLabel),
          ]),
          button(
            'confirm-order',
            {
              type: 'button',
              class: 'button button-block',
              disabled: checkout.confirmDisabled,
              *click() {
                const lines = yield* cart.cartLines();
                if (lines.length) yield* placeOrderProcess.mutate(lines);
              },
            },
            checkout.confirmLabel,
          ),
          ifNode(placeOrderProcess.hasException, () =>
            p({ class: 'notice error', role: 'alert' }, checkout.failureLabel),
          ),
          a(
            'cancel-checkout',
            { class: 'text-link center' },
            '← Retour au panier',
          ).pipe(CraftRouterLink({ to: 'panier' })),
        ]),
      ]),
    ]);
  },
).pipe(withProviders(() => [provideCheckoutPageView()]));
