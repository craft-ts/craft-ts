import {
  a,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  li,
  main,
  p,
  section,
  span,
  ul,
} from '@craft-ts/component';
import { withProviders, CraftRouterLink } from '@craft-ts/core';
import { Cart, PromoClock } from './shop-state';
import { pricingOf } from './pricing';
import { StorefrontView, provideStorefrontView } from './storefront-view';
import { ProductView, provideProductView } from './product-view';
import {
  addToCartControl,
  priceTag,
  productCard,
  productVisual,
} from './storefront-parts';

export const ProductPage = craftComponent('EcommerceProductPage', function* () {
  const { storeQuery } = yield* StorefrontView();
  const {
    currentProduct: product,
    relatedProducts,
    categoryLabel,
    stockLevel,
    stockLabel: productStockLabel,
    formulaGroupsLabel,
  } = yield* ProductView();
  const cart = yield* Cart();
  const { promoNow } = yield* PromoClock();
  const pricing = pricingOf(
    storeQuery.promotion,
    storeQuery.products,
    promoNow,
  );
  return main({ 'aria-busy': storeQuery.isLoading }, [
    a('back-catalog', { class: 'text-link back-link' }, '← La boutique').pipe(
      CraftRouterLink({ to: 'catalogue' }),
    ),
    ifNode(
      storeQuery.isLoading,
      () =>
        div({ class: 'product-layout' }, [
          div({ class: 'visual skeleton', 'data-size': 'hero' }),
          div({ class: 'panel skeleton' }),
        ]),
      () =>
        ifNode(
          'product-found',
          function* () {
            return (yield* product()) !== undefined;
          },
          () =>
            div({ class: 'product-layout' }, [
              productVisual(product, 'hero'),
              section({ class: 'product-info' }, [
                span({ class: 'badge' }, categoryLabel),
                heading({ class: 'page-title' }, function* () {
                  return (yield* product())?.name ?? '';
                }),
                p({ class: 'lead' }, function* () {
                  return (yield* product())?.description ?? '';
                }),
                div({ class: 'price-row' }, [
                  priceTag(pricing, product, 'large'),
                  span(
                    { class: 'stock-hint', 'data-level': stockLevel },
                    productStockLabel,
                  ),
                ]),
                ifNode(
                  'formula-groups',
                  function* () {
                    return (yield* product())?.kind === 'formule';
                  },
                  () => ul({ class: 'formula-rules' }, formulaGroupsLabel),
                ),
                addToCartControl(cart, pricing, product, 'large'),
                ul({ class: 'reassurance' }, [
                  li('🕖 Préparé le matin même'),
                  li('🛍 Retrait offert au comptoir'),
                  li('🔒 Paiement de démonstration, sans carte'),
                ]),
              ]),
            ]),
          () =>
            div({ class: 'empty-state' }, [
              span({ class: 'empty-emoji', 'aria-hidden': 'true' }, '🫙'),
              heading({ level: 2 }, 'Produit introuvable'),
              p(
                { class: 'muted' },
                'Il a peut-être quitté la carte. Jetez un œil au reste de la boutique.',
              ),
              a('missing-shop', { class: 'button' }, 'Voir la boutique').pipe(
                CraftRouterLink({ to: 'catalogue' }),
              ),
            ]),
        ),
    ),
    ifNode(
      'has-related',
      function* () {
        return (yield* relatedProducts()).length > 0;
      },
      () =>
        section({ class: 'related' }, [
          div({ class: 'section-head' }, [
            heading({ level: 2, class: 'section-title' }, 'Vous aimerez aussi'),
          ]),
          div(
            { class: 'grid' },
            forNode(relatedProducts, { track: (item) => item.id }, (item) =>
              productCard(cart, pricing, storeQuery.categories, item),
            ),
          ),
        ]),
    ),
  ]);
}).pipe(withProviders(() => [provideStorefrontView(), provideProductView()]));
