import {
  a,
  article,
  aside,
  button,
  div,
  ifNode,
  p,
  span,
  strong,
} from '@craft-ts/component';
import {
  CraftRouterLink,
  type CraftRouterLinkInput,
  type GetServiceOutput,
} from '@craft-ts/core';
import {
  categoryName,
  categoryTone,
  euros,
  productEmoji,
  stockLabel,
} from './shop-format';
import { quantityInCart, type Cart } from './shop-state';
import {
  isPromotionActive,
  promotionCountdown,
  type Promotion,
} from '../shared/promotion';
import type { Category, Product } from '../shared/model';
import type { Pricing, Read } from './pricing';
import { isAvailable } from '../shared/model';

/** La fiche d'un produit : la composition pour une formule. */
export function productDestination(product: Product): CraftRouterLinkInput {
  return product.kind === 'formule'
    ? { to: 'formule/:productId', params: { productId: product.id } }
    : { to: 'produit/:productId', params: { productId: product.id } };
}

/** Le service Cart, que les pages passent aux gabarits partagés. */
type CartApi = GetServiceOutput<typeof Cart>;

/** La promotion de la semaine et le temps qu'il lui reste, à la seconde. */
export function promoBanner(
  promotion: Read<Promotion | undefined>,
  categories: Read<readonly Category[]>,
  now: Read<number>,
) {
  const active = function* () {
    return isPromotionActive(yield* promotion(), yield* now());
  };
  return ifNode(
    'promo-banner',
    function* () {
      return (yield* promotion()) !== undefined;
    },
    () =>
      aside(
        {
          class: 'promo-banner',
          'aria-label': 'Promotion de la semaine',
          'data-state': function* () {
            return (yield* active()) ? 'active' : 'ended';
          },
        },
        [
          span({ class: 'promo-emoji', 'aria-hidden': 'true' }, '🥐'),
          div({ class: 'promo-copy' }, [
            strong(function* () {
              return (yield* promotion())?.title ?? '';
            }),
            span(function* () {
              const value = yield* promotion();
              return value
                ? `−${value.percentOff} % sur toutes les ${categoryName(yield* categories(), value.categoryId).toLowerCase()}`
                : '';
            }),
          ]),
          div({ class: 'promo-timer', role: 'timer' }, [
            span({ class: 'promo-label' }, function* () {
              return (yield* active()) ? 'Se termine dans' : 'La promotion est';
            }),
            span({ class: 'promo-countdown' }, function* () {
              const value = yield* promotion();
              return value ? promotionCountdown(value, yield* now()) : '';
            }),
          ]),
        ],
      ),
  );
}

/** Le prix, et le prix de carte barré quand il est remisé. */
export function priceTag(
  pricing: Pricing,
  product: Read<Product | undefined>,
  size: 'card' | 'large',
) {
  return span({ class: 'price-tag' }, [
    ifNode(
      'promo-was',
      function* () {
        const value = yield* product();
        return value !== undefined && (yield* pricing.promoted(value));
      },
      () =>
        span({ class: 'price-was' }, function* () {
          const value = yield* product();
          return value ? euros(value.price) : '';
        }),
    ),
    span(
      {
        class: size === 'large' ? 'price large' : 'price',
        'data-promo': function* () {
          const value = yield* product();
          return value && (yield* pricing.promoted(value)) ? 'true' : undefined;
        },
      },
      function* () {
        const value = yield* product();
        return value ? euros(yield* pricing.price(value)) : '';
      },
    ),
  ]);
}

export function productVisual(
  product: Read<Product | undefined>,
  size: 'card' | 'hero' | 'thumb',
) {
  return div(
    {
      class: 'visual',
      'data-size': size,
      'data-tone': function* () {
        const value = yield* product();
        return value ? categoryTone(value.categoryId) : 'sage';
      },
    },
    [
      span({ class: 'visual-emoji', 'aria-hidden': 'true' }, function* () {
        const value = yield* product();
        return value ? productEmoji(value) : '🍽️';
      }),
    ],
  );
}

/**
 * Le bouton « Ajouter » devient un sélecteur de quantité dès que le produit est
 * dans le panier : on voit ce qu'on a déjà pris, et on ajuste sans quitter la page.
 */
export function addToCartControl(
  cart: CartApi,
  pricing: Pricing,
  product: Read<Product | undefined>,
  size: 'compact' | 'large',
) {
  return ifNode(
    'in-cart',
    function* () {
      const value = yield* product();
      return (
        value?.kind === 'simple' &&
        quantityInCart(yield* cart.cartLines(), value.id) > 0
      );
    },
    () =>
      div({ class: 'stepper', 'data-size': size }, [
        button(
          'decrease',
          {
            type: 'button',
            class: 'stepper-button',
            'aria-label': 'Retirer un exemplaire',
            *click() {
              const value = yield* product();
              if (value) yield* cart.cartLines.decreaseProduct(value.id);
            },
          },
          '−',
        ),
        span({ class: 'stepper-value', 'aria-live': 'polite' }, function* () {
          const value = yield* product();
          const quantity = value
            ? quantityInCart(yield* cart.cartLines(), value.id)
            : 0;
          return size === 'large'
            ? `${quantity} dans le panier`
            : String(quantity);
        }),
        button(
          'increase',
          {
            type: 'button',
            class: 'stepper-button',
            'aria-label': 'Ajouter un exemplaire',
            disabled: function* () {
              const value = yield* product();
              return (
                value?.kind !== 'simple' ||
                quantityInCart(yield* cart.cartLines(), value.id) >= value.stock
              );
            },
            *click() {
              const value = yield* product();
              if (value) yield* cart.cartLines.increaseProduct(value.id);
            },
          },
          '+',
        ),
      ]),
    () =>
      ifNode(
        'formula-link',
        function* () {
          return (yield* product())?.kind === 'formule';
        },
        () =>
          a(
            'add-product',
            { class: 'button add-button', 'data-size': size },
            'Composer →',
          ).pipe(
            CraftRouterLink(function* () {
              const value = yield* product();
              return value && productDestination(value);
            }),
          ),
        () =>
          button(
            'add-product',
            {
              type: 'button',
              class: 'button add-button',
              'data-size': size,
              disabled: function* () {
                const value = yield* product();
                return !value || !isAvailable(value);
              },
              *click() {
                const value = yield* product();
                if (value?.kind === 'simple' && value.stock > 0)
                  yield* cart.cartLines.add({
                    productId: value.id,
                    quantity: 1,
                  });
              },
            },
            function* () {
              const value = yield* product();
              if (!value) return 'Ajouter';
              if (value.kind === 'simple' && value.stock <= 0) return 'Épuisé';
              return size === 'large'
                ? `Ajouter au panier · ${euros(yield* pricing.price(value))}`
                : '+ Ajouter';
            },
          ),
      ),
  );
}

export function productCard(
  cart: CartApi,
  pricing: Pricing,
  categories: Read<readonly Category[]>,
  product: Read<Product>,
) {
  const productLink = function* () {
    return productDestination(yield* product());
  };
  return article(
    {
      class: 'card',
      'data-sold-out': function* () {
        return isAvailable(yield* product()) ? undefined : 'true';
      },
    },
    [
      a(
        'open-visual',
        {
          class: 'card-visual',
          'aria-label': function* () {
            return `Voir ${(yield* product()).name}`;
          },
        },
        [
          productVisual(product, 'card'),
          ifNode(
            'formula-tag',
            function* () {
              return (yield* product()).kind === 'formule';
            },
            () => span({ class: 'corner-tag' }, 'À composer'),
          ),
          ifNode(
            'promo-tag',
            function* () {
              return yield* pricing.promoted(yield* product());
            },
            () => span({ class: 'corner-tag', 'data-tone': 'promo' }, 'Promo'),
          ),
          ifNode(
            'formula-count',
            function* () {
              const value = yield* product();
              return (
                value.kind === 'formule' &&
                quantityInCart(yield* cart.cartLines(), value.id) > 0
              );
            },
            () =>
              span({ class: 'corner-tag', 'data-tone': 'ink' }, function* () {
                return `${quantityInCart(yield* cart.cartLines(), (yield* product()).id)} au panier`;
              }),
          ),
        ],
      ).pipe(CraftRouterLink(productLink)),
      div({ class: 'card-body' }, [
        span({ class: 'badge' }, function* () {
          return categoryName(
            yield* categories(),
            (yield* product()).categoryId,
          );
        }),
        a('open-title', { class: 'card-title' }, function* () {
          return (yield* product()).name;
        }).pipe(CraftRouterLink(productLink)),
        p({ class: 'card-text' }, function* () {
          return (yield* product()).description;
        }),
        div({ class: 'card-foot' }, [
          div([
            priceTag(pricing, product, 'card'),
            span(
              {
                class: 'stock-hint',
                'data-level': function* () {
                  const value = yield* product();
                  return value.kind === 'simple' && value.stock <= 3
                    ? 'low'
                    : undefined;
                },
              },
              function* () {
                const value = yield* product();
                return value.kind === 'simple'
                  ? stockLabel(value.stock)
                  : 'Formule';
              },
            ),
          ]),
          addToCartControl(cart, pricing, product, 'compact'),
        ]),
      ]),
    ],
  );
}
