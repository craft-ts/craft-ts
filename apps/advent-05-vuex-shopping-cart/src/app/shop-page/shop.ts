/**
 * The data of the Vuex "shopping-cart" example, as pure functions.
 *
 * Upstream keeps them in the store modules (`getters`, `mutations`) and in
 * `currency.js`; here everything that needs neither a clock nor a random
 * source lives in this file, and the store (`shop-store.ts`) only says when
 * each function applies.
 */

export interface Product {
  readonly id: number;
  readonly title: string;
  readonly price: number;
  readonly inventory: number;
}

/** Upstream cart item shape: `[{ id, quantity }]`. */
export interface CartItem {
  readonly id: number;
  readonly quantity: number;
}

/** One row of upstream getter `cartProducts`: a cart item joined with its product. */
export interface CartLine {
  readonly id: number;
  readonly title: string;
  readonly price: number;
  readonly quantity: number;
}

/** Upstream `checkoutStatus`: `null`, then `'successful'` or `'failed'`. */
export type CheckoutStatus = 'successful' | 'failed' | null;

/** How the simulated server answers a checkout. Upstream: always random. */
export type CheckoutOutcome = 'random' | 'success' | 'failure';

/** What a checkout sends: the cart as it was before it was emptied. */
export interface Order {
  readonly items: readonly CartItem[];
  readonly outcome: CheckoutOutcome;
}

/** One line of `ProductList.vue`, ready to bind. */
export interface ProductView {
  readonly product: Product;
  readonly label: string;
  /** Not upstream: the remaining stock, shown so the decrement is visible. */
  readonly stockLabel: string;
  /** `:disabled="!product.inventory"` */
  readonly soldOut: boolean;
}

/** Upstream `api/shop.js` `_products`. */
export const PRODUCTS: readonly Product[] = [
  { id: 1, title: 'iPad 4 Mini', price: 500.01, inventory: 2 },
  { id: 2, title: 'H&M T-Shirt White', price: 10.99, inventory: 10 },
  { id: 3, title: 'Charli XCX - Sucker CD', price: 19.99, inventory: 5 },
];

/** Upstream `setTimeout(…, 100)` in `getProducts` and `buyProducts`. */
export const SHOP_LATENCY_MS = 100;

export const NO_ITEMS: readonly CartItem[] = [];
export const NO_PRODUCTS: readonly Product[] = [];

/** Upstream mutations `pushProductToCart` and `incrementItemQuantity`. */
export function addItem(
  items: readonly CartItem[],
  id: number,
): readonly CartItem[] {
  return items.some((item) => item.id === id)
    ? items.map((item) =>
        item.id === id ? { ...item, quantity: item.quantity + 1 } : item,
      )
    : [...items, { id, quantity: 1 }];
}

/** How many units of a product a list of cart items holds. */
export function quantityOf(items: readonly CartItem[], id: number): number {
  return items.find((item) => item.id === id)?.quantity ?? 0;
}

/** Server side of a successful checkout: the sold units leave the warehouse. */
export function sell(
  stock: readonly Product[],
  items: readonly CartItem[],
): readonly Product[] {
  return availableStock(stock, [items]);
}

/**
 * Upstream mutation `products/decrementProductInventory`, as a derivation.
 *
 * Vuex keeps a mutable copy of the stock and decrements it on every add. Here
 * the stock a shopper can still take is computed: what the server has, minus
 * what each list of items holds (the cart, and the pending checkout, since the
 * cart is already empty while the order is in flight).
 */
export function availableStock(
  stock: readonly Product[],
  held: readonly (readonly CartItem[])[],
): readonly Product[] {
  return stock.map((product) => ({
    ...product,
    inventory:
      product.inventory -
      held.reduce((total, items) => total + quantityOf(items, product.id), 0),
  }));
}

/** Upstream getter `cartProducts`: an item without its product is dropped. */
export function cartLines(
  items: readonly CartItem[],
  products: readonly Product[],
): readonly CartLine[] {
  return items.flatMap(({ id, quantity }) => {
    const product = products.find((candidate) => candidate.id === id);
    return product
      ? [{ id, title: product.title, price: product.price, quantity }]
      : [];
  });
}

/** Upstream getter `cartTotalPrice`. */
export function totalPrice(lines: readonly CartLine[]): number {
  return lines.reduce((total, line) => total + line.price * line.quantity, 0);
}

/** Upstream `buyProducts`: `Math.random() > 0.5` succeeds. */
export function checkoutSucceeds(
  outcome: CheckoutOutcome,
  random: number,
): boolean {
  if (outcome === 'random') return random > 0.5;
  return outcome === 'success';
}

const digits = /(\d{3})(?=\d)/g;

/** Upstream `currency.js`, with its defaults (`$`, two decimals). */
export function currency(value: number, symbol = '$', decimals = 2): string {
  if (!Number.isFinite(value)) return '';
  const stringified = Math.abs(value).toFixed(decimals);
  const integer = decimals ? stringified.slice(0, -1 - decimals) : stringified;
  const head = integer.length % 3;
  const prefix =
    head > 0 ? integer.slice(0, head) + (integer.length > 3 ? ',' : '') : '';
  const fraction = decimals ? stringified.slice(-1 - decimals) : '';
  const sign = value < 0 ? '-' : '';
  return (
    sign +
    symbol +
    prefix +
    integer.slice(head).replace(digits, '$1,') +
    fraction
  );
}

/** Upstream `ProductList.vue`: `{{ title }} - {{ currency(price) }}`. */
export function productLabel(product: Product): string {
  return `${product.title} - ${currency(product.price)}`;
}

export function productView(product: Product): ProductView {
  return {
    product,
    label: productLabel(product),
    stockLabel: `stock ${product.inventory}`,
    soldOut: !product.inventory,
  };
}

/** Upstream `ShoppingCart.vue`: `{{ title }} - {{ currency(price) }} x {{ quantity }}`. */
export function cartLineLabel(line: CartLine): string {
  return `${line.title} - ${currency(line.price)} x ${line.quantity}`;
}

/** Upstream `<p v-show="checkoutStatus">Checkout {{ checkoutStatus }}.</p>`. */
export function checkoutStatusLabel(status: CheckoutStatus): string {
  return status ? `Checkout ${status}.` : '';
}
