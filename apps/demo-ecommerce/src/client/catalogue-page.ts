import {
  asyncStateNode,
  button,
  craftComponent,
  div,
  forNode,
  heading,
  ifNode,
  input,
  main,
  nav,
  noFeedback,
  p,
  span,
} from '@craft-ts/component';
import {
  withProviders,
  craftComputed,
  craftException,
  craftMethod,
  craftService,
  craftSleep,
  isCraftException,
  query,
} from '@craft-ts/core';
import { searchCatalog } from './api';
import { Cart, PromoClock } from './shop-state';
import { catalogueQueryParams } from './catalogue-query-params';
import { pricingOf } from './pricing';
import { StorefrontView, provideStorefrontView } from './storefront-view';
import { productCard, promoBanner } from './storefront-parts';

/** Le catalogue n'a pas répondu : ce n'est pas « aucun résultat ». */
const catalogUnavailable = () =>
  craftException({ _tag: 'CatalogPageUnavailable' });

export const { SearchView, provideSearchView } = craftService(
  { name: 'searchView', providedIn: 'toProvide' },
  function* () {
    yield* query(
      'searchQuery',
      {
        params: function* () {
          const { q, category, page } =
            yield* (yield* catalogueQueryParams())();
          return { query: q.trim(), category, page: page + 1 };
        },
        loader: function* ({ params }) {
          // La frappe ne lance pas une requête par lettre.
          if (params.query) yield* craftSleep(300, { owner: 'catalog-search' });
          try {
            const found = yield* searchCatalog(params);
            // Les refus typés du serveur reviennent comme des valeurs.
            return isCraftException(found) ? catalogUnavailable() : found;
          } catch {
            return catalogUnavailable();
          }
        },
      },
      function* ({ reload, resource }) {
        yield* craftMethod('retry', () => reload());
        // Lu sur la valeur brute : `settledValue()` reste suspendu le temps
        // minimal de l'indicateur, et un clic sur la page affichée y échouerait.
        yield* craftComputed('shownPage', function* () {
          const found = yield* resource.value();
          const page = found?.page ?? 1;
          const pageCount = found?.pageCount ?? 1;
          const total = found?.total ?? 0;
          return {
            page,
            pageCount,
            total,
            summaryLabel: `Page ${page} sur ${pageCount} · ${total} produit${total > 1 ? 's' : ''}`,
          };
        });
      },
    );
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
        return (yield* searchQuery.settledValue()).items;
      },
    );
    const firstLoad = yield* craftComputed('firstLoad', function* () {
      return (yield* searchQuery.status()) === 'loading';
    });
    const loadFailed = yield* craftComputed('loadFailed', function* () {
      return yield* searchQuery.hasException();
    });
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
      asyncStateNode(searchQuery, {
        loading: noFeedback('Des cartes fantômes occupent la grille.'),
        reloading: noFeedback(
          'La page précédente reste affichée pendant le chargement.',
        ),
        exception: {
          CatalogPageUnavailable: () =>
            div({ class: 'notice error' }, [
              p('Le catalogue n’a pas répondu. Vérifiez la connexion.'),
              button(
                'retry-search',
                {
                  type: 'button',
                  class: 'chip',
                  click: searchQuery.retry,
                },
                'Réessayer',
              ),
            ]),
        },
      }),
      ifNode(
        firstLoad,
        () =>
          div({ class: 'grid' }, [
            div({ class: 'card skeleton' }),
            div({ class: 'card skeleton' }),
            div({ class: 'card skeleton' }),
          ]),
        () =>
          ifNode(
            loadFailed,
            () => [],
            () =>
              div([
                div(
                  { class: 'grid' },
                  forNode(
                    visibleProducts,
                    {
                      track: (product) => product.id,
                      empty: () =>
                        p(
                          { class: 'empty-note' },
                          'Aucun produit ne correspond.',
                        ),
                    },
                    (product) =>
                      productCard(
                        cart,
                        pricing,
                        storeQuery.categories,
                        product,
                      ),
                  ),
                ),
                nav(
                  { class: 'pager', 'aria-label': 'Pagination du catalogue' },
                  [
                    button(
                      'previous-page',
                      {
                        type: 'button',
                        class: 'chip',
                        'aria-disabled': function* () {
                          return (yield* searchQuery.shownPage()).page <= 1
                            ? 'true'
                            : 'false';
                        },
                        *click() {
                          const { page } = yield* searchQuery.shownPage();
                          // `page` compte à partir de 1, l'URL à partir de 0.
                          if (page > 1) yield* filters.goToPage(page - 2);
                        },
                      },
                      '← Précédente',
                    ),
                    span({ 'aria-live': 'polite' }, function* () {
                      return (yield* searchQuery.shownPage()).summaryLabel;
                    }),
                    button(
                      'next-page',
                      {
                        type: 'button',
                        class: 'chip',
                        'aria-disabled': function* () {
                          const { page, pageCount } =
                            yield* searchQuery.shownPage();
                          return page >= pageCount ? 'true' : 'false';
                        },
                        *click() {
                          const { page, pageCount } =
                            yield* searchQuery.shownPage();
                          if (page < pageCount) yield* filters.goToPage(page);
                        },
                      },
                      'Suivante →',
                    ),
                  ],
                ),
              ]),
          ),
      ),
    ]);
  },
).pipe(withProviders(() => [provideStorefrontView(), provideSearchView()]));
