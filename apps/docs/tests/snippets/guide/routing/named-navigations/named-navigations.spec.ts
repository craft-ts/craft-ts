// @vitest-environment jsdom
/* oxlint-disable craft-ts/max-craft-declarations-per-file, craft-ts/require-route-heading-outline -- one short example per region */
import { CraftRouterOutlet, renderCraftComponent } from '@craft-ts/component';
import { describe, expect, it, onTestFinished } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region routes
import { loadCraftComponent } from '@craft-ts/component';
import {
  craftRoute,
  craftRoutes,
  historyBack,
  type CraftRouteRegistry,
} from '@craft-ts/core';
import { provideProductView } from './product';

export const { shopRoutes } = craftRoutes('shop', [
  craftRoute('shop', {
    ...loadCraftComponent(() => import('./product').then((m) => m.ShopPage)),
    handleNavigations: {
      back: () => historyBack({ fallback: { to: 'home' } }),
      // { productId: string; kind: 'single' | 'bundle' }
      openProduct: ({ productId, kind }) =>
        kind === 'bundle'
          ? { to: 'bundles/:productId', params: { productId } }
          : { to: 'products/:productId', params: { productId } },
    },
  }).withProviders(() => [provideProductView()]),
]);

type ShopPath =
  | 'home'
  | 'shop'
  | 'login'
  | 'cart'
  | 'products/:productId'
  | 'bundles/:productId';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NamedNavigations: CraftRouteRegistry<ShopPath>;
  }
}
// #endregion routes

// #region service-answer
import { Session } from './product';

export const guardedShop = craftRoute('shop', {
  ...loadCraftComponent(() => import('./product').then((m) => m.ShopPage)),
  handleNavigations: {
    back: () => historyBack({ fallback: { to: 'home' } }),
    openProduct: function* ({ productId }) {
      return (yield* Session.isOpen())
        ? { to: 'products/:productId', params: { productId } }
        : { to: 'login' };
    },
  },
}).withProviders(() => [provideProductView()]);
// #endregion service-answer

// #region navigate
import { button, craftComponent } from '@craft-ts/component';
import { craftMethod, craftService, navigate } from '@craft-ts/core';

export const { Basket, provideBasket } = craftService(
  { name: 'Basket', providedIn: 'toProvide' },
  function* () {
    yield* craftMethod('add', function* () {
      // ... then
      yield* navigate('basketFilled');
    });
  },
);

export const BundlePage = craftComponent('BundlePage', () =>
  button('addBundle', { type: 'button', click: Basket.add }, 'Add the bundle'),
);

export const bundle = craftRoute('bundles/:productId', {
  ...loadCraftComponent(async () => BundlePage),
  handleNavigations: { basketFilled: () => ({ to: 'cart' }) },
}).withProviders(() => [provideBasket()]);
// #endregion navigate

// #region layout
import { a, div, handleNavigations, nav } from '@craft-ts/component';

export const Menu = craftComponent('Menu', () =>
  nav({ 'aria-label': 'Shop' }, [
    a('openCart', {}, 'Cart'),
    a('openHelp', {}, 'Help'),
  ]),
);

export const Layout = craftComponent('Layout', () =>
  // `openCart` is answered here; `openHelp` goes on to the route.
  handleNavigations(Menu(), { openCart: () => ({ to: 'cart' }) }),
);
// #endregion layout

// #region parent
import { parentRoute } from '@craft-ts/core';

const { menuRoutes } = craftRoutes('menu', [
  craftRoute('menu', {
    ...loadCraftComponent(async () => Layout),
    handleNavigations: { openHelp: parentRoute },
  }),
]);

export const area = craftRoute('area', {
  ...loadCraftComponent(async () => Shell),
  loadChildren: async () => menuRoutes.toRoutes(),
  handleNavigations: { openHelp: () => ({ to: 'home' }) },
});
// #endregion parent

// #region rename
import { renameNavigations } from '@craft-ts/component';

export const Panel = craftComponent('Panel', () =>
  div([a('back', {}, 'Close')]),
);

export const PanelPage = craftComponent('PanelPage', () =>
  div([
    a('back', {}, 'Back'),
    Panel().pipe(renameNavigations({ back: 'closePanel' })),
  ]),
);

export const panel = craftRoute('panel', {
  ...loadCraftComponent(async () => PanelPage),
  handleNavigations: {
    back: () => historyBack({ fallback: { to: 'home' } }),
    closePanel: () => ({ to: 'shop' }),
  },
});
// #endregion rename

import { provideCraftRouter } from '@craft-ts/core';

const Shell = craftComponent('Shell', () => div(CraftRouterOutlet()));

describe('guide/routing/named-navigations.md', () => {
  it('gives each link the address its route answers', async () => {
    const { pageRoutes } = craftRoutes('page', [guardedShop]);
    for (const [routes, expected] of [
      [shopRoutes.toRoutes(), ['/home', null, '/products/p1', '/bundles/p2']],
      [pageRoutes.toRoutes(), ['/home', null, '/products/p1', '/products/p2']],
    ] as const) {
      // oxlint-disable-next-line craft-ts/no-manual-craft-routing -- the page the test opens on
      window.history.replaceState(null, '', '/shop');
      const view = await renderCraftComponent(CraftRouterOutlet, {
        providers: provideCraftRouter(routes),
      });
      onTestFinished(() => view.destroy());
      await expect
        .poll(() =>
          [...view.element.querySelectorAll('a')].map((link) =>
            link.getAttribute('href'),
          ),
        )
        .toEqual(expected);
    }
  });

  it('compiles the other answers', () => {
    expect([bundle.path, area.path, panel.path]).toEqual([
      'bundles/:productId',
      'area',
      'panel',
    ]);
  });
});
