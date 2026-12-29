// The start of the home page example, written the way an application writes it:
// compiling the `bootstrapCraft` call is the check.
import {
  bootstrapCraft,
  craftComponent,
  CraftRouterOutlet,
  loadCraftComponent,
  provideCraftRootComponent,
} from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftAppConfig,
  craftRoute,
  craftRoutes,
  provideCraftRouter,
  withProviders,
} from '@craft-ts/core';

export const { cartRoutes } = craftRoutes('cart', [
  craftRoute('cart', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./cart-page')).then(
        (module: typeof import('./cart-page')) => module.CartPage,
      ),
    ),
  }),
]);

assertExhaustiveRouteExceptions(cartRoutes);

const App = craftComponent('App', () => CraftRouterOutlet());

export function startCart() {
  return bootstrapCraft({
    config: craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(App),
        provideCraftRouter(cartRoutes.toRoutes()),
      ]),
    ),
  });
}
