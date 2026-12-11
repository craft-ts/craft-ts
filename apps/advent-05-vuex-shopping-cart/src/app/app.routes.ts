import { loadCraftComponent } from '@craft-ts/component';
import {
  assertExhaustiveRouteExceptions,
  craftRoutes,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';

export const { shopRoutes } = craftRoutes('shop', [
  { path: '', redirectTo: '/shop' },
  {
    path: 'shop',
    ...loadCraftComponent(({ withRetry }) =>
      withRetry(import('./shop-page/shop-page')).then(
        (entry) => entry.ShopPage,
      ),
    ),
  },
  { path: '**', redirectTo: '/shop' },
]);

assertExhaustiveRouteExceptions(shopRoutes);

type _CanRunShop = CanRun<
  RouteCheckedDI<
    ComponentDepsOf<(typeof import('./shop-page/shop-page'))['ShopPage']>,
    never,
    never,
    'component: shop'
  >
>;
