import {
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  input,
  main,
  p,
  span,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftService,
  craftSleep,
  query,
} from '@craft-ts/core';
import { searchCatalog } from './api';
import { Cart, PromoClock } from './shop-state';
import { catalogueQueryParams } from './catalogue-query-params';
import type { Product } from '../shared/model';
import { pricingOf } from './pricing';
import {
  isAvailable,
  StorefrontView,
  provideStorefrontView,
} from './storefront-view';
import { productCard, promoBanner } from './storefront-parts';

export const { SearchView, provideSearchView } = craftService(
  { name: 'searchView', providedIn: 'toProvide' },
  function* () {
    yield* query('searchQuery', {
      params: function* () {
        return (yield* (yield* catalogueQueryParams()).q()).trim();
      },
      loader: function* ({ params: search }) {
        if (!search) return [] as Product[];
        yield* craftSleep(300, { owner: 'catalog-search' });
        try {
          return yield* searchCatalog({ query: search });
        } catch {
          return [] as Product[];
        }
      },
    });
  },
);

export const CataloguePage = craftComponent(
  'EcommerceCataloguePage',
  function* () {
    const { storeQuery } = yield* StorefrontView();
    const { searchQuery } = yield* SearchView();
    const cart = yield* Cart();
    const filters = yield* catalogueQueryParams();
    const { promoNow } = yield* PromoClock();
    const pricing = pricingOf(
      storeQuery.promotion,
      storeQuery.products,
      promoNow,
    );
    // Une catégorie inconnue dans l'URL revient à « Tout ».
    const activeCategory = yield* craftComputed('activeCategory', function* () {
      const wanted = yield* filters.category();
      const categories = yield* storeQuery.categories();
      return categories.some((category) => category.id === wanted)
        ? wanted
        : 'all';
    });
    const visibleProducts = yield* craftComputed(
      'visibleProducts',
      function* () {
        const filter = yield* activeCategory();
        const search = (yield* filters.q()).trim();
        const source = search
          ? ((yield* searchQuery.value()) ?? [])
          : yield* storeQuery.products();
        const products = source.filter(
          (product) => filter === 'all' || product.categoryId === filter,
        );
        // Les produits épuisés restent visibles, en fin de liste, pour qu'on sache qu'ils reviendront.
        return [
          ...products.filter(isAvailable),
          ...products.filter((product) => !isAvailable(product)),
        ];
      },
    );
    return main([
      div({ class: 'page-head' }, [
        div([
          span({ class: 'eyebrow' }, 'Le comptoir'),
          heading({ class: 'page-title' }, 'La boutique'),
          p(
            { class: 'subtitle' },
            'Tout est préparé avec soin. Ajoutez, ajustez les quantités, le panier suit.',
          ),
        ]),
        input('catalog-search', {
          type: 'search',
          'aria-label': 'Rechercher un produit',
          placeholder: 'Rechercher un produit',
          value: function* () {
            return yield* filters.q();
          },
          input(event) {
            const value = event.currentTarget.value;
            return filters.search(value);
          },
        }),
      ]),
      promoBanner(storeQuery.promotion, storeQuery.categories, promoNow),
      div(
        {
          class: 'chips',
          role: 'toolbar',
          'aria-label': 'Filtrer par catégorie',
        },
        [
          button(
            'filter-all',
            {
              type: 'button',
              class: 'chip',
              'aria-pressed': function* () {
                return (yield* activeCategory()) === 'all' ? 'true' : 'false';
              },
              *click() {
                yield* filters.choose('all');
              },
            },
            'Tout',
          ),
          forNode(
            storeQuery.categories,
            { track: (category) => category.id },
            (category) =>
              button(
                'filter-category',
                {
                  type: 'button',
                  class: 'chip',
                  'aria-pressed': function* () {
                    return (yield* activeCategory()) === (yield* category()).id
                      ? 'true'
                      : 'false';
                  },
                  *click() {
                    yield* filters.choose((yield* category()).id);
                  },
                },
                function* () {
                  return (yield* category()).name;
                },
              ),
          ),
        ],
      ),
      ifNode(
        storeQuery.isLoading,
        () =>
          div({ class: 'grid' }, [
            div({ class: 'card skeleton' }),
            div({ class: 'card skeleton' }),
            div({ class: 'card skeleton' }),
          ]),
        () =>
          div(
            { class: 'grid' },
            forNode(
              visibleProducts,
              {
                track: (product) => product.id,
                empty: () =>
                  p(
                    { class: 'empty-note' },
                    'Rien dans cette catégorie pour le moment.',
                  ),
              },
              (product) =>
                productCard(cart, pricing, storeQuery.categories, product),
            ),
          ),
      ),
    ]);
  },
).pipe(withProviders(() => [provideStorefrontView(), provideSearchView()]));
