/**
 * Upstream `api/shop.js` ("Mocking client-server processing"), as a Craft
 * service and two generator loaders.
 *
 * Vuex passes callbacks to `setTimeout`; here the latency is `craftSleep` and
 * the coin toss is `CraftRandomRuntime`, so tests drive a virtual clock and a
 * fixed random source, and a recorded session can replay both. A refused
 * checkout is a typed `craftException` instead of an `errorCb()` call.
 *
 * One addition: upstream's `_products` never changes, so the server forgets
 * every sale. Here the warehouse keeps its stock and a successful checkout
 * answers with the catalogue after the sale, which the client's catalogue
 * query takes as its new value.
 */
import {
  craftException,
  craftGen,
  craftMethod,
  CraftRandomRuntime,
  craftService,
  craftSleep,
  state,
} from '@craft-ts/core';
import {
  checkoutSucceeds,
  PRODUCTS,
  sell,
  SHOP_LATENCY_MS,
  type CartItem,
  type Order,
} from './shop';

/** The simulated server: one warehouse for the whole application. */
export const { ShopServer } = craftService(
  { name: 'ShopServer', providedIn: 'global' },
  function* () {
    yield* state('warehouse', PRODUCTS, function* ({ update }) {
      yield* craftMethod('sell', (items: readonly CartItem[]) =>
        update((stock) => sell(stock, items)),
      );
    });
  },
);

/** Upstream `getProducts(cb)`: the catalogue after 100 ms. */
export function* getProducts() {
  yield* craftSleep(SHOP_LATENCY_MS, { owner: 'shop-get-products' });
  return yield* ShopServer.warehouse();
}

/** Upstream `(Math.random() > 0.5) ? cb() : errorCb()`. */
const acceptOrder = craftGen(function* (order: Order) {
  const random = yield* CraftRandomRuntime();
  return checkoutSucceeds(order.outcome, random.next())
    ? true
    : craftException({ _tag: 'CHECKOUT_FAILED' });
});

/** Upstream `buyProducts(products, cb, errorCb)`: answers after 100 ms. */
export function* buyProducts(order: Order) {
  yield* craftSleep(SHOP_LATENCY_MS, { owner: 'shop-buy-products' });
  yield* acceptOrder(order);
  yield* ShopServer.warehouse.sell(order.items);
  return yield* ShopServer.warehouse();
}
