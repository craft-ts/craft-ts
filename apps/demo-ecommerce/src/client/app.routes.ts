import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  historyBack,
  type CraftRouteRegistry,
} from '@craft-ts/core';
import { catalogueQueryParams } from './catalogue-query-params';
import {
  orderIdPathParam,
  paidTotalQueryParams,
} from './order-confirmation-params';
import { productIdPathParam } from './product-id-path-params';
import { StorefrontView, provideStorefrontView } from './storefront-view';
import { provideCartLogsPageState } from './cart-logs-state';

export const { ecommerceRoutes: appRoutes } = craftRoutes('ecommerce', [
  craftRoute('', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./home-page')).then((module) => module.HomePage),
    ),
    handleNavigations: {
      openShop: () => ({ to: 'catalogue' }),
      openProduct: ({ productId, kind }) =>
        kind === 'formule'
          ? { to: 'formule/:productId', params: { productId } }
          : { to: 'produit/:productId', params: { productId } },
      composeFormula: () => ({
        to: 'formule/:productId',
        params: { productId: 'pause-cafe' },
      }),
    },
  }),
  craftRoute(
    'catalogue',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./catalogue-page')).then(
          (module) => module.CataloguePage,
        ),
      ),
      queryParams: [catalogueQueryParams],
      handleNavigations: {
        openProduct: ({ productId, kind }) =>
          kind === 'formule'
            ? { to: 'formule/:productId', params: { productId } }
            : { to: 'produit/:productId', params: { productId } },
      },
    },
    {
      // La page affiche elle-même la panne et propose de réessayer : rester.
      CatalogPageUnavailable: craftExceptionHandler(function* ({ noop }) {
        return noop();
      }),
    },
  ),
  craftRoute('produit/:productId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./product-page')).then((module) => module.ProductPage),
    ),
    handleNavigations: {
      back: () => historyBack({ fallback: { to: 'catalogue' } }),
      openShop: () => ({ to: 'catalogue' }),
      openProduct: ({ productId, kind }) =>
        kind === 'formule'
          ? { to: 'formule/:productId', params: { productId } }
          : { to: 'produit/:productId', params: { productId } },
    },
    pathParams: { productId: productIdPathParam },
  }),
  craftRoute('formule/:productId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./formula-page')).then((module) => module.FormulaPage),
    ),
    handleNavigations: {
      back: () => historyBack({ fallback: { to: 'catalogue' } }),
      openShop: () => ({ to: 'catalogue' }),
      formulaAdded: () => ({ to: 'panier' }),
    },
    pathParams: { productId: productIdPathParam },
  }),
  craftRoute('panier', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./cart-page')).then((module) => module.CartPage),
    ),
  }),
  craftRoute('panier-logs', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./cart-logs-page')).then(
        (module) => module.CartLogsPage,
      ),
    ),
  }).withProviders(() => [provideCartLogsPageState()]),
  craftRoute('paiement', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./checkout-page')).then(
        (module) => module.CheckoutPage,
      ),
    ),
    navigateWhen: {
      orderPlaced: function* () {
        const order = yield* StorefrontView.placeOrderProcess.placedOrder();
        return order
          ? {
              to: 'merci/:orderId',
              params: { orderId: order.id },
              queryParams: { total: order.total },
            }
          : undefined;
      },
    },
  }).withProviders(() => [provideStorefrontView()]),
  craftRoute('merci/:orderId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./thanks-page')).then((module) => module.ThanksPage),
    ),
    pathParams: { orderId: orderIdPathParam },
    queryParams: [paidTotalQueryParams],
  }),
  craftRoute('connexion', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./account-pages')).then((module) => module.LoginPage),
    ),
  }),
  craftRoute('admin', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./admin-page')).then((module) => module.AdminPage),
    ),
  }),
]);

assertExhaustiveRouteExceptions(appRoutes);

// Chemins écrits à la main : les dériver de `appRoutes` ferait boucler le typage,
// car les pages chargées ici appellent elles-mêmes `CraftRouter.navigate`.
type EcommerceRoutePath =
  | ''
  | 'catalogue'
  | 'produit/:productId'
  | 'formule/:productId'
  | 'panier'
  | 'panier-logs'
  | 'paiement'
  | 'merci/:orderId'
  | 'connexion'
  | 'admin';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    Ecommerce: CraftRouteRegistry<
      EcommerceRoutePath,
      { 'merci/:orderId': { queryParams: { total: string | number } } }
    >;
  }
}
