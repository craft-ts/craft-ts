// The route check of the home page example, written the way an application
// writes it. `typecheck-spec` runs it.
import { loadCraftComponent } from '@craft-ts/component';
import {
  craftRoute,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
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

type _CheckCartDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./cart-page'))['CartPage']>,
  'CraftRouter',
  never,
  'component: cart'
>;
type _CanRunCart = CanRun<_CheckCartDI>;
