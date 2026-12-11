/**
 * Upstream `store/modules/products.js` and `store/modules/cart.js`, as one
 * Craft service.
 *
 * Vuex actions commit several mutations, across modules, in a fixed order.
 * Here an action emits one event and every value that changes declares its own
 * reaction to it: adding a product puts it in the cart and clears the status;
 * requesting a checkout empties the cart (optimistically), starts the
 * `checkout` mutation, records the order in flight and clears the status.
 *
 * The rollback is the heart of the example. Vuex keeps `savedCartItems` in a
 * closure and writes it back from `errorCb`. Here the saved cart travels as the
 * params of the request, and the cart declares what it becomes when that
 * request fails: `onMutationException: ({ mutationParams }) => …items`.
 */
import {
  craftComputed,
  craftMethod,
  craftService,
  insertReactOnMutation,
  insertStatePipe,
  insertStateReactOnMutation,
  mutation,
  on$,
  query,
  queryParams,
  source$,
  state,
} from '@craft-ts/core';
import {
  addItem,
  availableStock,
  cartLineLabel,
  cartLines,
  checkoutStatusLabel,
  currency,
  NO_ITEMS,
  NO_PRODUCTS,
  productView,
  totalPrice,
  type CheckoutOutcome,
  type CheckoutStatus,
  type Order,
  type Product,
} from './shop';
import { buyProducts, getProducts } from './shop-api';

const OUTCOMES: readonly CheckoutOutcome[] = ['random', 'success', 'failure'];

const outcomeCodec = {
  decode: (value: string): CheckoutOutcome =>
    OUTCOMES.find((outcome) => outcome === value) ?? 'random',
  encode: (value: CheckoutOutcome) => value,
};

/** A function, so the state keeps the whole `CheckoutStatus` type. */
const noStatus = (): CheckoutStatus => null;

export const { ShopStore, provideShopStore } = craftService(
  { name: 'ShopStore', providedIn: 'toProvide' },
  function* () {
    // `cart/addProductToCart` and `cart/checkout`, as events. The payload of
    // `productAdded$` is the product id; `checkoutRequested$` carries the cart
    // as it was before the checkout emptied it.
    const productAdded$ = yield* source$<number, 'productAdded$'>(
      'productAdded$',
    );
    const checkoutRequested$ = yield* source$<Order, 'checkoutRequested$'>(
      'checkoutRequested$',
    );

    // Not upstream: picks how the simulated server answers (`?checkout=`).
    // Upstream always tosses a coin, and its e2e tests force success with
    // `navigator.webdriver`.
    const simulator = yield* queryParams(
      'simulator',
      { state: { checkout: { fallbackValue: 'random', codec: outcomeCodec } } },
      function* ({ patch }) {
        yield* craftMethod('choose', function* (outcome: string) {
          yield* patch({ checkout: outcomeCodec.decode(outcome) });
        });
      },
    );

    // `cart/checkout` → `shop.buyProducts(products, cb, errorCb)`.
    const checkout = yield* mutation('checkout', {
      method: checkoutRequested$,
      loader: function* ({ params }) {
        return yield* buyProducts(params);
      },
    });

    // Module `products`: `getAllProducts` when the page opens. The query only
    // holds what the server said: a successful checkout answers with the
    // warehouse after the sale.
    const products = yield* query(
      'products',
      {
        params: () => 'catalogue',
        loader: function* () {
          return yield* getProducts();
        },
        defaultValue: NO_PRODUCTS,
      },
      insertReactOnMutation(checkout, {
        update: ({ mutationResource, queryResource }) =>
          mutationResource.value() ?? queryResource.value() ?? NO_PRODUCTS,
      }),
    );

    // The order in flight: its items have left the cart but not the warehouse.
    const pendingOrder = yield* state(
      'pendingOrder',
      NO_ITEMS,
      insertStatePipe(
        function* ({ set }) {
          yield* on$(checkoutRequested$, (order) => set(order.items));
        },
        insertStateReactOnMutation(checkout, {
          update: () => NO_ITEMS,
          onMutationException: () => NO_ITEMS,
        }),
      ),
    );

    // Module `cart`, `state.items`.
    const cart = yield* state(
      'cart',
      NO_ITEMS,
      insertStatePipe(
        function* ({ update, set }) {
          yield* on$(productAdded$, (id) =>
            update((items) => addItem(items, id)),
          );
          // `commit('setCartItems', { items: [] })` before the request.
          yield* on$(checkoutRequested$, () => set(NO_ITEMS));
        },
        // "rollback to the cart saved before sending the request"
        insertStateReactOnMutation(checkout, {
          onMutationException: ({ mutationParams }) => mutationParams.items,
        }),
        function* ({ state: items }) {
          // Getters `cartProducts` and `cartTotalPrice`.
          yield* craftComputed('rows', function* () {
            const catalogue = (yield* products.value()) ?? NO_PRODUCTS;
            return cartLines(yield* items(), catalogue).map((line) => ({
              id: line.id,
              label: cartLineLabel(line),
            }));
          });
          yield* craftComputed('totalLabel', function* () {
            const catalogue = (yield* products.value()) ?? NO_PRODUCTS;
            const lines = cartLines(yield* items(), catalogue);
            return `Total: ${currency(totalPrice(lines))}`;
          });
          yield* craftComputed('isEmpty', function* () {
            return (yield* items()).length === 0;
          });
        },
      ),
    );

    // `cart.checkoutStatus`: cleared by both actions, then set by the outcome.
    yield* state(
      'checkoutStatus',
      noStatus(),
      insertStatePipe(
        function* ({ set }) {
          yield* on$(productAdded$, () => set(noStatus()));
          yield* on$(checkoutRequested$, () => set(noStatus()));
        },
        insertStateReactOnMutation(checkout, {
          update: (): CheckoutStatus => 'successful',
          onMutationException: (): CheckoutStatus => 'failed',
        }),
        function* ({ state: status }) {
          yield* craftComputed('label', function* () {
            return checkoutStatusLabel(yield* status());
          });
        },
      ),
    );

    // `ProductList.vue` rows, with the stock a shopper can still take.
    yield* craftComputed('productRows', function* () {
      const catalogue = (yield* products.value()) ?? NO_PRODUCTS;
      const held = [yield* cart(), yield* pendingOrder()];
      return availableStock(catalogue, held).map(productView);
    });

    // `cart/addProductToCart`: `if (product.inventory > 0)`.
    yield* craftMethod('addProductToCart', function* (product: Product) {
      if (product.inventory > 0) productAdded$.emit(product.id);
    });

    // `cart/checkout`: the template disables the button while the cart is empty.
    yield* craftMethod('checkoutCart', function* () {
      checkoutRequested$.emit({
        items: yield* cart(),
        outcome: (yield* simulator()).checkout,
      });
    });
  },
);
