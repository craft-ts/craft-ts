import {
  a,
  aside,
  button,
  craftComponent,
  div,
  forNode,
  header,
  heading,
  ifNode,
  label,
  li,
  main,
  option,
  p,
  safeUrl,
  section,
  select,
  span,
  ul,
} from '@craft-ts/component';
import { withProviders } from '@craft-ts/component';
import { eventValue } from './event-value';
import { ProductItem } from './product-item';
import { shop } from './shop.style';
import { provideShopStore, ShopStore } from './shop-store';

const SOURCE_URL =
  'https://github.com/vuejs/vuex/tree/bd907467b8392d6671bb115738285ff7f63d0cf6/examples/composition/shopping-cart';

const MAPPING = [
  {
    upstream: 'products/getAllProducts → setProducts',
    port: 'query products ; la réponse du checkout la met à jour',
  },
  {
    upstream: 'addProductToCart : 3 commits',
    port: 'productAdded$ ; panier et statut réagissent',
  },
  {
    upstream: 'decrementProductInventory (copie mutable)',
    port: 'stock dérivé : serveur − panier − commande en vol',
  },
  {
    upstream: 'checkout : setCartItems([]) avant la requête',
    port: 'on$(checkoutRequested$) → panier vide',
  },
  {
    upstream: 'shop.buyProducts(cb, errorCb)',
    port: 'mutation checkout : craftSleep + CraftRandomRuntime',
  },
  {
    upstream: 'errorCb → setCartItems(savedCartItems)',
    port: 'onMutationException → mutationParams.items',
  },
  {
    upstream: 'getters cartProducts / cartTotalPrice',
    port: 'craftComputed rows / totalLabel',
  },
];

const OUTCOME_CHOICES = [
  { value: 'random', text: 'Pile ou face (amont)' },
  { value: 'success', text: 'Toujours accepter' },
  { value: 'failure', text: 'Toujours refuser' },
];

export const ShopPage = craftComponent('ShopPage', () =>
  main({ class: shop.root }, [
    header({ class: shop.masthead }, [
      p({ class: shop.eyebrow }, 'Avent CraftTS / 05'),
      p({ class: shop.eyebrow }, '11 déc. 2026'),
    ]),
    section({ class: shop.intro }, [
      p({ class: shop.accentLabel }, 'Vuex → CraftTS'),
      heading({ class: shop.title }, 'Panier optimiste'),
      p(
        { class: shop.lede },
        'L’exemple « shopping-cart » de Vuex : ajouter un produit le retire du stock ; valider vide le panier tout de suite, avant la réponse du serveur simulé (100 ms, une chance sur deux d’échouer). En cas d’échec, le panier revient tel qu’il était.',
      ),
    ]),
    section({ class: shop.workbench }, [
      section({ class: shop.panel, 'aria-labelledby': 'products-heading' }, [
        header({ class: shop.panelHeader }, [
          heading(
            { id: 'products-heading', class: shop.panelTitle },
            'Products',
          ),
        ]),
        ifNode('productsLoading', ShopStore.products.isLoading, () =>
          p({ class: shop.copy, role: 'status' }, 'Chargement du catalogue…'),
        ),
        ul(
          { class: shop.list, 'data-testid': 'product-list' },
          forNode(
            ShopStore.productRows,
            { track: (row) => row.product.id },
            (row) => ProductItem({ row }),
          ),
        ),
        section({ class: shop.cart, 'aria-labelledby': 'cart-heading' }, [
          heading({ id: 'cart-heading', class: shop.panelTitle }, 'Your Cart'),
          ifNode('cartEmpty', ShopStore.cart.isEmpty, () =>
            p(
              { class: shop.hint, 'data-testid': 'cart-empty' },
              'Please add some products to cart.',
            ),
          ),
          ul(
            { class: shop.list, 'data-testid': 'cart-list' },
            forNode(ShopStore.cart.rows, { track: (row) => row.id }, (row) =>
              li({ class: shop.entry }, function* () {
                return (yield* row()).label;
              }),
            ),
          ),
          p(
            { class: shop.total, 'data-testid': 'cart-total' },
            ShopStore.cart.totalLabel,
          ),
          div({ class: shop.toolbar }, [
            button(
              'checkout',
              {
                type: 'button',
                class: shop.control,
                disabled: ShopStore.cart.isEmpty,
                click: ShopStore.checkoutCart,
              },
              'Checkout',
            ),
            ifNode('checkoutPending', ShopStore.checkout.isLoading, () =>
              span(
                { class: shop.pending, 'data-testid': 'checkout-pending' },
                'Paiement en cours… le panier est déjà vidé.',
              ),
            ),
          ]),
          p(
            {
              class: shop.status,
              role: 'status',
              'data-testid': 'checkout-status',
            },
            ShopStore.checkoutStatus.label,
          ),
        ]),
      ]),
      aside({ class: shop.inspector, 'aria-labelledby': 'inspector-heading' }, [
        p({ class: shop.accentLabel }, 'Amont → portage'),
        heading(
          { id: 'inspector-heading', class: shop.panelTitle },
          'Qui écrit quoi',
        ),
        ul(
          { class: shop.mapping },
          MAPPING.map(({ upstream, port }) =>
            li({ class: shop.mappingRow }, [
              span({ class: shop.code }, upstream),
              ' → ',
              span({ class: shop.code }, port),
            ]),
          ),
        ),
        label({ class: shop.field, htmlFor: 'checkout-outcome' }, [
          span({ class: shop.accentLabel }, 'Serveur simulé'),
          select(
            'checkoutOutcome',
            {
              id: 'checkout-outcome',
              class: shop.control,
              value: ShopStore.simulator.checkout,
              *change(event: Event) {
                yield* ShopStore.simulator.choose(eventValue(event));
              },
            },
            OUTCOME_CHOICES.map((choice) =>
              option({ value: choice.value }, choice.text),
            ),
          ),
        ]),
        section({ class: shop.experiment }, [
          p({ class: shop.accentLabel }, 'À essayer'),
          p(
            { class: shop.copy },
            'Choisissez « Toujours refuser », ajoutez deux produits puis validez : le panier se vide pendant 100 ms, puis revient avec « Checkout failed. ». Le stock, lui, reste décompté.',
          ),
        ]),
        a(
          'openUpstreamVuex',
          {
            class: shop.source,
            href: safeUrl(SOURCE_URL),
            'data-navigation': 'external',
          },
          'Exemple officiel Vuex ↗',
        ),
      ]),
    ]),
  ]),
).pipe(withProviders([provideShopStore()]));
