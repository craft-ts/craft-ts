import { deepYieldable } from '@craft-ts/core';
import {
  button,
  craftComponent,
  div,
  forNode,
  heading,
  main,
  p,
  article,
  aside,
  section,
  span,
  strong,
} from '@craft-ts/component';
import { CartLogsPageState } from './cart-logs-state';

export const CartLogsPage = craftComponent('CartLogsPage', function* () {
  const cart = yield* CartLogsPageState();

  return main({ class: 'page cart-logs-page' }, [
    div({ class: 'page-head' }, [
      div([
        span({ class: 'eyebrow' }, 'Atelier · session instrumentée'),
        heading({ class: 'page-title' }, 'Un panier sous observation'),
        p(
          { class: 'subtitle' },
          'Ajoutez, ajustez ou retirez des articles. Chaque action émet un log métier et les arguments de la méthode apparaissent dans la session de debug.',
        ),
      ]),
      span({ class: 'cart-logs-badge' }, 'Logs métier actifs'),
    ]),
    div({ class: 'cart-logs-layout' }, [
      section({ class: 'cart-logs-products' }, [
        div({ class: 'cart-logs-section-head' }, [
          heading({ level: 2, class: 'summary-title' }, 'À ajouter'),
          span({ class: 'muted' }, 'Choisissez un produit'),
        ]),
        div(
          { class: 'cart-logs-product-list' },
          forNode(
            deepYieldable(cart.products),
            { track: (product) => product.id },
            (product) =>
              article({ class: 'cart-logs-product' }, [
                span(
                  { class: 'cart-logs-emoji', 'aria-hidden': 'true' },
                  function* () {
                    return (yield* product()).emoji ?? '🛍️';
                  },
                ),
                div({ class: 'cart-logs-product-copy' }, [
                  strong(product.name),
                  span({ class: 'muted' }, product.stockLabel),
                ]),
                button(
                  'add-to-observed-cart',
                  {
                    type: 'button',
                    class: 'button cart-logs-add',
                    'aria-label': product.addLabel,
                    *click() {
                      yield* CartLogsPageState.addProduct(yield* product.id());
                    },
                  },
                  'Ajouter',
                ),
              ]),
          ),
        ),
      ]),
      aside({ class: 'summary cart-logs-summary' }, [
        div({ class: 'cart-logs-section-head' }, [
          heading({ level: 2, class: 'summary-title' }, 'Votre panier'),
          span({ class: 'cart-logs-count' }, cart.itemCountLabel),
        ]),
        div(
          { class: 'cart-logs-lines' },
          forNode(
            deepYieldable(cart.observedLines),
            {
              track: (line) => line.productId,
              empty: () =>
                p(
                  { class: 'muted cart-logs-empty' },
                  'Le panier est vide. Ajoutez un produit pour commencer.',
                ),
            },
            (line) =>
              article({ class: 'cart-logs-line' }, [
                div({ class: 'cart-logs-line-copy' }, [
                  strong(function* () {
                    return (yield* line()).product?.name ?? 'Produit';
                  }),
                  span({ class: 'muted' }, line.quantityLabel),
                ]),
                div({ class: 'cart-logs-controls' }, [
                  button(
                    'decrease-observed-quantity',
                    {
                      type: 'button',
                      class: 'stepper-button',
                      'aria-label': line.decreaseLabel,
                      *click() {
                        yield* CartLogsPageState.changeQuantity(
                          yield* line.productId(),
                          -1,
                        );
                      },
                    },
                    '−',
                  ),
                  span(
                    { class: 'stepper-value', 'aria-live': 'polite' },
                    function* () {
                      return String((yield* line()).quantity);
                    },
                  ),
                  button(
                    'increase-observed-quantity',
                    {
                      type: 'button',
                      class: 'stepper-button',
                      'aria-label': line.increaseLabel,
                      disabled: function* () {
                        const value = yield* line();
                        return value.quantity >= (value.product?.stock ?? 0);
                      },
                      *click() {
                        yield* CartLogsPageState.changeQuantity(
                          yield* line.productId(),
                          1,
                        );
                      },
                    },
                    '+',
                  ),
                  button(
                    'remove-observed-product',
                    {
                      type: 'button',
                      class: 'cart-logs-remove',
                      'aria-label': line.removeLabel,
                      *click() {
                        yield* CartLogsPageState.removeProduct(
                          yield* line.productId(),
                        );
                      },
                    },
                    'Retirer',
                  ),
                ]),
              ]),
          ),
        ),
        div({ class: 'cart-logs-total' }, [
          span('Total estimé'),
          strong(cart.observedTotalLabel),
        ]),
        button(
          'empty-observed-cart',
          {
            type: 'button',
            class: 'button button-block cart-logs-clear',
            disabled: function* () {
              return (yield* cart.itemCount()) === 0;
            },
            *click() {
              yield* CartLogsPageState.emptyCart();
            },
          },
          'Vider le panier',
        ),
        p(
          { class: 'cart-logs-hint' },
          'Les lignes « cart.* » dans les logs viennent des craft methods et des méthodes d’insertion, avec leurs arguments.',
        ),
      ]),
    ]),
  ]);
});
