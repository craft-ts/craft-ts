// @vitest-environment jsdom
import { mountCraftComponent } from '@craft-ts/component';
import {
  CraftInjector,
  provideCraftRandomRuntime,
  provideCraftRouter,
  provideCraftTemporalRuntime,
  VirtualCraftTemporalRuntime,
} from '@craft-ts/core';
import { CraftTestBed } from '@craft-ts/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHOP_LATENCY_MS } from './shop';
import { ShopPage } from './shop-page';

let clock: VirtualCraftTemporalRuntime;
let element: HTMLElement;
let mounted: { destroy(): void } | undefined;
/** What the next `Math.random()` of upstream `buyProducts` returns. */
let coin = 0.9;

beforeEach(() => {
  CraftTestBed.resetTestingModule();
  clock = new VirtualCraftTemporalRuntime(0);
  coin = 0.9;
  CraftTestBed.configureTestingModule({
    providers: [
      provideCraftRouter([]),
      provideCraftTemporalRuntime(clock),
      provideCraftRandomRuntime({ next: () => coin, uuid: () => 'uuid' }),
    ],
  });
  element = document.createElement('div');
  document.body.append(element);
});

afterEach(() => {
  mounted?.destroy();
  mounted = undefined;
  document.body.replaceChildren();
});

async function wait(ms: number) {
  await clock.advanceBy(ms);
  CraftTestBed.tick();
}

async function openShop() {
  mounted = mountCraftComponent(
    ShopPage,
    element,
    CraftTestBed.inject(CraftInjector),
  );
  CraftTestBed.tick();
  await wait(SHOP_LATENCY_MS);
}

const texts = (selector: string) =>
  [...element.querySelectorAll<HTMLElement>(selector)].map((node) =>
    (node.textContent ?? '').trim(),
  );
const products = () =>
  texts('[data-testid="product-list"] li > span:first-child');
const stock = () => texts('[data-testid="stock"]');
const cart = () => texts('[data-testid="cart-list"] li');
const total = () => texts('[data-testid="cart-total"]')[0];
const status = () => texts('[data-testid="checkout-status"]')[0];
const pending = () => element.querySelector('[data-testid="checkout-pending"]');
const addButtons = () => [
  ...element.querySelectorAll<HTMLButtonElement>(
    'button[data-craft-name="addToCart"]',
  ),
];
const checkoutButton = () =>
  element.querySelector<HTMLButtonElement>(
    'button[data-craft-name="checkout"]',
  );

function click(target: HTMLButtonElement | null | undefined) {
  expect(target).toBeTruthy();
  target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  CraftTestBed.tick();
}

const add = (index: number) => click(addButtons()[index]);

describe('ShopPage', () => {
  it('loads the catalogue after the simulated latency', async () => {
    mounted = mountCraftComponent(
      ShopPage,
      element,
      CraftTestBed.inject(CraftInjector),
    );
    CraftTestBed.tick();
    expect(element.textContent).toContain('Chargement du catalogue…');
    expect(products()).toEqual([]);

    await wait(SHOP_LATENCY_MS);
    expect(products()).toEqual([
      'iPad 4 Mini - $500.01',
      'H&M T-Shirt White - $10.99',
      'Charli XCX - Sucker CD - $19.99',
    ]);
    expect(stock()).toEqual(['stock 2', 'stock 10', 'stock 5']);
    expect(texts('[data-testid="cart-empty"]')).toEqual([
      'Please add some products to cart.',
    ]);
    expect(checkoutButton()?.disabled).toBe(true);
  });

  it('moves stock into the cart and disables a sold-out product', async () => {
    await openShop();
    add(0);
    add(1);
    add(0);

    expect(stock()).toEqual(['stock 0', 'stock 9', 'stock 5']);
    expect(addButtons()[0]?.disabled).toBe(true);
    expect(cart()).toEqual([
      'iPad 4 Mini - $500.01 x 2',
      'H&M T-Shirt White - $10.99 x 1',
    ]);
    expect(total()).toBe('Total: $1,011.01');

    // Upstream guards `product.inventory > 0`: a sold-out product is ignored.
    add(0);
    expect(cart()[0]).toBe('iPad 4 Mini - $500.01 x 2');
  });

  it('empties the cart before the server answers, then keeps it empty on success', async () => {
    await openShop();
    add(1);
    add(2);

    click(checkoutButton());
    expect(cart()).toEqual([]);
    expect(pending()).not.toBeNull();
    expect(status()).toBe('');
    expect(checkoutButton()?.disabled).toBe(true);

    await wait(SHOP_LATENCY_MS);
    expect(pending()).toBeNull();
    expect(status()).toBe('Checkout successful.');
    expect(cart()).toEqual([]);
    expect(stock()).toEqual(['stock 2', 'stock 9', 'stock 4']);
  });

  it('rolls the cart back to what it was when the checkout fails', async () => {
    coin = 0.5; // `Math.random() > 0.5` is false: the order is refused.
    await openShop();
    add(0);
    add(1);
    add(1);
    const before = cart();

    click(checkoutButton());
    expect(cart()).toEqual([]);
    expect(total()).toBe('Total: $0.00');

    await wait(SHOP_LATENCY_MS - 1);
    expect(cart()).toEqual([]);
    await wait(1);

    expect(status()).toBe('Checkout failed.');
    expect(cart()).toEqual(before);
    expect(total()).toBe('Total: $521.99');
    // The stock is not given back: the items are in the cart again.
    expect(stock()).toEqual(['stock 1', 'stock 8', 'stock 5']);
    expect(checkoutButton()?.disabled).toBe(false);
  });

  it('clears the status on the next add, and a retry can succeed', async () => {
    coin = 0.1;
    await openShop();
    add(2);
    click(checkoutButton());
    await wait(SHOP_LATENCY_MS);
    expect(status()).toBe('Checkout failed.');

    add(2);
    expect(status()).toBe('');
    expect(cart()).toEqual(['Charli XCX - Sucker CD - $19.99 x 2']);

    coin = 0.7;
    click(checkoutButton());
    await wait(SHOP_LATENCY_MS);
    expect(status()).toBe('Checkout successful.');
    expect(cart()).toEqual([]);
  });

  it('keeps the upstream overwrite, but not its stock leak, when adding during a failing checkout', async () => {
    coin = 0.2;
    await openShop();
    add(0);
    click(checkoutButton());

    // The cart is empty while the request runs, so the user can add again.
    add(1);
    expect(cart()).toEqual(['H&M T-Shirt White - $10.99 x 1']);

    await wait(SHOP_LATENCY_MS);
    // `setCartItems({ items: savedCartItems })` overwrites the new item…
    expect(cart()).toEqual(['iPad 4 Mini - $500.01 x 1']);
    // …upstream keeps its stock decremented (a leak); the derived stock
    // gives it back.
    expect(stock()).toEqual(['stock 1', 'stock 10', 'stock 5']);
  });

  it('lets the simulator force the answer, whatever the coin says', async () => {
    coin = 0.99;
    await openShop();
    const outcome = element.querySelector<HTMLSelectElement>('select');
    expect(outcome?.value).toBe('random');
    if (outcome) {
      outcome.value = 'failure';
      outcome.dispatchEvent(new Event('change', { bubbles: true }));
    }
    CraftTestBed.tick();

    add(1);
    click(checkoutButton());
    await wait(SHOP_LATENCY_MS);
    expect(status()).toBe('Checkout failed.');
    expect(cart()).toEqual(['H&M T-Shirt White - $10.99 x 1']);
  });
});
