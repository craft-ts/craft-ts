// The routes of the home page example, and the page `/cart` in the online demo.
// The two copies of this file are kept identical by
// `tools/release-local.test.mjs`.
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
