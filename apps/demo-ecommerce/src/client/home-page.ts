import {
  a,
  craftComponent,
  div,
  forNode,
  heading,
  li,
  main,
  p,
  section,
  span,
  strong,
  ul,
} from '@craft-ts/component';
import { deepYieldable, withProviders } from '@craft-ts/core';
import { Cart, PromoClock } from './shop-state';
import { pricingOf } from './pricing';
import { StorefrontView, provideStorefrontView } from './storefront-view';
import { productCard, promoBanner } from './storefront-parts';

export const HomePage = craftComponent('EcommerceHomePage', function* () {
  const { storeQuery } = yield* StorefrontView();
  const cart = yield* Cart();
  const { promoNow } = yield* PromoClock();
  const pricing = pricingOf(
    storeQuery.promotion,
    storeQuery.products,
    promoNow,
  );
  return main([
    section({ class: 'hero' }, [
      div({ class: 'hero-copy' }, [
        span({ class: 'eyebrow' }, 'Une pause qui fait du bien'),
        heading('Du bon, tout simplement.'),
        p(
          'Un café de quartier, des pâtisseries du matin et des formules à composer selon vos envies.',
        ),
        div({ class: 'hero-actions' }, [
          a(
            'openShop',
            { class: 'button button-light' },
            'Découvrir la boutique →',
          ),
          a(
            'composeFormula',
            { class: 'button button-outline' },
            'Composer une formule',
          ),
        ]),
      ]),
      div({ class: 'hero-art', 'aria-hidden': 'true' }, [
        span('☕'),
        span('🥐'),
        span('🍪'),
      ]),
    ]),
    promoBanner(storeQuery.promotion, storeQuery.categories, promoNow),
    ul({ class: 'perks' }, [
      li([
        strong('Préparé le matin même'),
        span('Viennoiseries sorties du four à 7 h.'),
      ]),
      li([
        strong('Retrait offert'),
        span('Votre commande vous attend au comptoir.'),
      ]),
      li([
        strong('Formules sur mesure'),
        span('Vous choisissez chaque élément.'),
      ]),
    ]),
    div({ class: 'section-head' }, [
      div([
        span({ class: 'eyebrow' }, 'À la carte'),
        heading({ level: 2, class: 'section-title' }, 'Les incontournables'),
      ]),
      a('openShop', { class: 'text-link' }, 'Tout voir →'),
    ]),
    div(
      { class: 'grid' },
      forNode(
        deepYieldable(storeQuery.featuredCards),
        { track: (card) => card.product.id },
        (card) => productCard(cart, pricing, storeQuery.categories, card),
      ),
    ),
  ]);
}).pipe(withProviders(() => [provideStorefrontView()]));
