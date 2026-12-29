// The route check of the home page example, written the way an application
// writes it: compiling this file is the check.
import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoute,
  craftRoutes,
} from '@craft-ts/core';

export const { cartRoutes } = craftRoutes('cart', [
  craftRoute('', {
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./cart-page')).then(
        (module: typeof import('./cart-page')) => module.CartPage,
      ),
    ),
  }),
]);

assertExhaustiveRouteExceptions(cartRoutes);
