import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoute,
  craftRoutes,
} from '@craft-ts/core';
import {
  productIdPathParam,
  provideProductIdPathParams,
} from './product-id-path-params';
import { provideCartLogsPageState } from './cart-logs-state';

export const { ecommerceRoutes: appRoutes } = craftRoutes('ecommerce', [
  craftRoute('', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./store-pages')).then((module) => module.HomePage),
    ),
  }),
  craftRoute('catalogue', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./store-pages')).then((module) => module.CataloguePage),
    ),
  }),
  craftRoute('produit/:productId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./store-pages')).then((module) => module.ProductPage),
    ),
    pathParams: { productId: productIdPathParam },
  }).withProviders(({ ProductIdPathParams }) => [
    provideProductIdPathParams(function* () {
      return yield* ProductIdPathParams();
    }),
  ]),
  craftRoute('formule/:productId', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./store-pages')).then((module) => module.FormulaPage),
    ),
    pathParams: { productId: productIdPathParam },
  }).withProviders(({ ProductIdPathParams }) => [
    provideProductIdPathParams(function* () {
      return yield* ProductIdPathParams();
    }),
  ]),
  craftRoute('panier', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./store-pages')).then((module) => module.CartPage),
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
      withRetry(import('./store-pages')).then((module) => module.CheckoutPage),
    ),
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
  | 'connexion'
  | 'admin';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    Ecommerce: readonly {
      [Path in EcommerceRoutePath]: { path: Path };
    }[EcommerceRoutePath][];
  }
}
