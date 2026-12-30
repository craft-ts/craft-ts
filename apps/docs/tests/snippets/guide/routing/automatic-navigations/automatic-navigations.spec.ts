// @vitest-environment jsdom
/* oxlint-disable craft-ts/max-craft-declarations-per-file, craft-ts/require-route-heading-outline -- one short example per region */
import {
  craftComponent,
  CraftRouterOutlet,
  main,
  renderCraftComponent,
} from '@craft-ts/component';
import { provideCraftRouter } from '@craft-ts/core';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { expect, it, onTestFinished } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region route
import { loadCraftComponent } from '@craft-ts/component';
import {
  craftRoute,
  craftRoutes,
  type CraftRouteRegistry,
} from '@craft-ts/core';
import { Checkout, provideCheckout } from './checkout';

export const payment = craftRoute('payment', {
  ...loadCraftComponent(() => import('./checkout').then((m) => m.PaymentPage)),
  navigateWhen: {
    orderPaid: function* () {
      const orderId = yield* Checkout.paidOrderId();
      return orderId
        ? { to: 'thanks/:orderId', params: { orderId } }
        : undefined;
    },
  },
}).withProviders(() => [provideCheckout()]);

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    AutomaticNavigations: CraftRouteRegistry<
      | 'payment'
      | 'thanks/:orderId'
      | 'notes/new'
      | 'notes/:noteId'
      | 'products/:productId'
      | 'basket'
    >;
  }
}
// #endregion route

// #region autosave-route
import { Draft, provideDraft } from './checkout';

export const newNote = craftRoute('notes/new', {
  ...loadCraftComponent(() => import('./checkout').then((m) => m.NewNotePage)),
  navigateWhen: {
    draftSaved: function* () {
      const noteId = yield* Draft.savedId();
      return noteId ? { to: 'notes/:noteId', params: { noteId } } : undefined;
    },
  },
}).withProviders(() => [provideDraft()]);
// #endregion autosave-route

// #region product-route
import { Basket, productIdPathParam, provideBasket } from './basket';

export const product = craftRoute('products/:productId', {
  ...loadCraftComponent(() => import('./basket').then((m) => m.ProductPage)),
  pathParams: { productId: productIdPathParam },
  navigateWhen: {
    productAdded: function* () {
      const added = yield* Basket.addedProductId();
      const shown = yield* productIdPathParam();
      return added === (yield* shown()) ? { to: 'basket' } : undefined;
    },
  },
}).withProviders(() => [provideBasket()]);
// #endregion product-route

const BasketPage = craftComponent('BasketPage', () => main('Your basket'));
const Thanks = craftComponent('Thanks', () => main('Thank you'));
const Note = craftComponent('Note', () => main('Saved note'));
const { automaticRoutes } = craftRoutes('automatic', [
  payment,
  newNote,
  product,
  craftRoute('basket', { ...loadCraftComponent(async () => BasketPage) }),
  craftRoute('thanks/:orderId', {
    ...loadCraftComponent(async () => Thanks),
  }),
  craftRoute('notes/:noteId', { ...loadCraftComponent(async () => Note) }),
]);

it.each([
  ['/payment', 'Pay', '/thanks/order-42', 'Thank you'],
  ['/notes/new', 'Write', '/notes/note-5', 'Saved note'],
])('leaves %s by itself', async (from, label, to, shown) => {
  // oxlint-disable-next-line craft-ts/no-manual-craft-routing -- the page the test opens on
  window.history.replaceState(null, '', from);
  const view = await renderCraftComponent(CraftRouterOutlet, {
    providers: [provideCraftRouter(automaticRoutes.toRoutes())],
  });
  onTestFinished(() => view.destroy());
  await expect.poll(() => view.element.textContent).toContain(label);
  view.element.querySelector('button')?.click();
  // oxlint-disable-next-line craft-ts/no-manual-craft-routing -- what the browser shows is what is tested
  await expect.poll(() => window.location.pathname).toBe(to);
  await expect.poll(() => view.element.textContent).toContain(shown);
});

it('leaves only the product that was added', async () => {
  // oxlint-disable-next-line craft-ts/no-manual-craft-routing -- the page the test opens on
  window.history.replaceState(null, '', '/products/p1');
  const view = await renderCraftComponent(CraftRouterOutlet, {
    providers: [provideCraftRouter(automaticRoutes.toRoutes())],
  });
  onTestFinished(() => view.destroy());
  const router = view.injector.run(() => ɵinjectCraftRouterRuntime())!;
  // oxlint-disable-next-line craft-ts/no-manual-craft-routing -- what the browser shows is what is tested
  const path = () => window.location.pathname;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
  const add = () => view.element.querySelector('button')?.click();
  await expect.poll(() => view.element.textContent).toContain('Add');

  add();
  await router.navigateByUrl('/products/p2');
  await settle();
  expect(path()).toBe('/products/p2');
  // Showing the added product again is an arrival, not a reason to leave.
  await router.navigateByUrl('/products/p1');
  await settle();
  expect(path()).toBe('/products/p1');
  await router.navigateByUrl('/products/p2');
  await settle();
  add();
  await expect.poll(path).toBe('/basket');
});
