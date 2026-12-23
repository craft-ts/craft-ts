import {
  a,
  article,
  aside,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  main,
  p,
  span,
  strong,
} from '@craft-ts/component';
import {
  withProviders,
  CraftRouterLink,
  craftComputed,
  craftService,
} from '@craft-ts/core';
import { euros, lineKey } from './shop-format';
import { Cart, PromoClock, quantityInCart } from './shop-state';
import type { CartLine, Product } from '../shared/model';
import { pricingOf } from './pricing';
import { StorefrontView, provideStorefrontView } from './storefront-view';
import { productVisual } from './storefront-parts';

function selectionSummary(
  line: CartLine,
  product: Product | undefined,
  products: readonly Product[],
  unitPrice: number,
): string {
  if (product?.kind !== 'formule' || !line.selections)
    return product?.kind === 'simple' ? euros(unitPrice) + ' l’unité' : '';
  const names = line.selections
    .flatMap((selection) => selection.productIds)
    .map((id) => products.find((item) => item.id === id)?.name ?? id);
  return names.length ? names.join(' · ') : 'Formule sans accompagnement';
}

export const { CartPageView, provideCartPageView } = craftService(
  { name: 'cartPageView', providedIn: 'toProvide' },
  function* () {
    const { storeQuery } = yield* StorefrontView();
    const cart = yield* Cart();
    const { promoNow } = yield* PromoClock();
    const pricing = pricingOf(
      storeQuery.promotion,
      storeQuery.products,
      promoNow,
    );
    yield* craftComputed('displayLines', function* () {
      const lines = yield* cart.cartLines();
      const products = yield* storeQuery.products();
      const result = [];
      for (const line of lines) {
        const product = products.find((item) => item.id === line.productId);
        const unitPrice = product ? yield* pricing.price(product) : 0;
        result.push({
          line,
          product,
          summaryLabel: selectionSummary(line, product, products, unitPrice),
          quantity: line.quantity,
          cannotIncrease:
            product?.kind === 'simple' &&
            quantityInCart(lines, product.id) >= product.stock,
          totalLabel: euros(unitPrice * line.quantity),
        });
      }
      return result;
    });
    yield* craftComputed('subtotalLabel', function* () {
      return euros(yield* pricing.total(yield* cart.cartLines()));
    });
    yield* craftComputed('countLabel', function* () {
      return `Sous-total · ${yield* cart.cartCount()} article(s)`;
    });
  },
);

export const CartPage = craftComponent('EcommerceCartPage', function* () {
  const cart = yield* Cart();
  const cartPage = yield* CartPageView();
  return main([
    span({ class: 'eyebrow' }, 'Avant de se régaler'),
    heading({ class: 'page-title' }, 'Votre panier'),
    ifNode(
      'cart-empty',
      function* () {
        return (yield* cart.cartCount()) === 0;
      },
      () =>
        div({ class: 'empty-state' }, [
          span({ class: 'empty-emoji', 'aria-hidden': 'true' }, '🧺'),
          heading({ level: 2 }, 'Votre panier est encore vide'),
          p(
            { class: 'muted' },
            'Un croissant, un flat white ? On vous attend.',
          ),
          a('empty-shop', { class: 'button' }, 'Voir la boutique').pipe(
            CraftRouterLink({ to: 'catalogue' }),
          ),
        ]),
      () =>
        div({ class: 'cart-layout' }, [
          div(
            { class: 'cart-lines' },
            forNode(
              cartPage.displayLines,
              { track: (line) => lineKey(line.line) },
              (line) =>
                article({ class: 'cart-line' }, [
                  productVisual(function* () {
                    return (yield* line()).product;
                  }, 'thumb'),
                  div({ class: 'cart-line-info' }, [
                    strong(function* () {
                      return (
                        (yield* line()).product?.name ??
                        'Produit retiré de la carte'
                      );
                    }),
                    span({ class: 'muted' }, function* () {
                      return (yield* line()).summaryLabel;
                    }),
                    div({ class: 'stepper', 'data-size': 'compact' }, [
                      button(
                        'line-decrease',
                        {
                          type: 'button',
                          class: 'stepper-button',
                          'aria-label': 'Retirer un exemplaire',
                          *click() {
                            yield* cart.cartLines.shift(
                              lineKey((yield* line()).line),
                              -1,
                            );
                          },
                        },
                        '−',
                      ),
                      span({ class: 'stepper-value' }, function* () {
                        return String((yield* line()).quantity);
                      }),
                      button(
                        'line-increase',
                        {
                          type: 'button',
                          class: 'stepper-button',
                          'aria-label': 'Ajouter un exemplaire',
                          disabled: function* () {
                            return (yield* line()).cannotIncrease;
                          },
                          *click() {
                            yield* cart.cartLines.shift(
                              lineKey((yield* line()).line),
                              1,
                            );
                          },
                        },
                        '+',
                      ),
                    ]),
                  ]),
                  div({ class: 'cart-line-end' }, [
                    span({ class: 'price' }, function* () {
                      return (yield* line()).totalLabel;
                    }),
                    button(
                      'remove-line',
                      {
                        type: 'button',
                        class: 'icon-button',
                        'aria-label': 'Retirer du panier',
                        *click() {
                          yield* cart.cartLines.remove(
                            lineKey((yield* line()).line),
                          );
                        },
                      },
                      '✕',
                    ),
                  ]),
                ]),
            ),
          ),
          aside({ class: 'summary' }, [
            heading({ level: 2, class: 'summary-title' }, 'Récapitulatif'),
            div({ class: 'summary-row' }, [
              span(cartPage.countLabel),
              span(cartPage.subtotalLabel),
            ]),
            div({ class: 'summary-row' }, [
              span('Retrait en boutique'),
              span({ class: 'free' }, 'Offert'),
            ]),
            div({ class: 'summary-total' }, [
              span('Total'),
              strong(cartPage.subtotalLabel),
            ]),
            a(
              'to-checkout',
              { class: 'button button-block' },
              'Passer commande →',
            ).pipe(CraftRouterLink({ to: 'paiement' })),
            a(
              'continue-shopping',
              { class: 'text-link center' },
              'Continuer mes achats',
            ).pipe(CraftRouterLink({ to: 'catalogue' })),
          ]),
        ]),
    ),
  ]);
}).pipe(withProviders(() => [provideStorefrontView(), provideCartPageView()]));
