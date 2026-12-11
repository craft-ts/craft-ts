import { describe, expect, it } from 'vitest';
import {
  addItem,
  cartLineLabel,
  cartLines,
  checkoutStatusLabel,
  checkoutSucceeds,
  currency,
  availableStock,
  PRODUCTS,
  sell,
  productView,
  totalPrice,
} from './shop';

describe('currency (upstream currency.js)', () => {
  it('formats with a dollar sign, two decimals and thousands separators', () => {
    expect(currency(500.01)).toBe('$500.01');
    expect(currency(0)).toBe('$0.00');
    expect(currency(1011.01)).toBe('$1,011.01');
    expect(currency(1234567.891)).toBe('$1,234,567.89');
    expect(currency(-10.5)).toBe('-$10.50');
    expect(currency(12, '€', 0)).toBe('€12');
    expect(currency(Number.NaN)).toBe('');
  });
});

describe('cart mutations', () => {
  it('pushes a new item, then increments its quantity', () => {
    const once = addItem([], 2);
    expect(once).toEqual([{ id: 2, quantity: 1 }]);
    expect(addItem(addItem(once, 1), 2)).toEqual([
      { id: 2, quantity: 2 },
      { id: 1, quantity: 1 },
    ]);
  });

  it('derives the stock left from what each list of items holds', () => {
    const cart = [{ id: 1, quantity: 1 }];
    const inFlight = [
      { id: 1, quantity: 1 },
      { id: 3, quantity: 2 },
    ];
    const left = availableStock(PRODUCTS, [cart, inFlight]);
    expect(left.map((product) => product.inventory)).toEqual([0, 10, 3]);
    expect(PRODUCTS[0]?.inventory).toBe(2);
  });

  it('takes sold units out of the warehouse', () => {
    const stock = sell(PRODUCTS, [{ id: 2, quantity: 4 }]);
    expect(stock.map((product) => product.inventory)).toEqual([2, 6, 5]);
  });
});

describe('getters', () => {
  it('joins cart items with products and sums the total', () => {
    const lines = cartLines(
      [
        { id: 3, quantity: 2 },
        { id: 99, quantity: 1 },
      ],
      PRODUCTS,
    );
    expect(lines).toEqual([
      { id: 3, title: 'Charli XCX - Sucker CD', price: 19.99, quantity: 2 },
    ]);
    expect(totalPrice(lines)).toBeCloseTo(39.98);
    expect(lines[0] && cartLineLabel(lines[0])).toBe(
      'Charli XCX - Sucker CD - $19.99 x 2',
    );
  });

  it('describes a product line and its stock', () => {
    expect(productView({ ...PRODUCTS[0]!, inventory: 0 })).toMatchObject({
      label: 'iPad 4 Mini - $500.01',
      stockLabel: 'stock 0',
      soldOut: true,
    });
  });
});

describe('checkout outcome', () => {
  it('succeeds above one half when random, like Math.random() > 0.5', () => {
    expect(checkoutSucceeds('random', 0.51)).toBe(true);
    expect(checkoutSucceeds('random', 0.5)).toBe(false);
    expect(checkoutSucceeds('success', 0)).toBe(true);
    expect(checkoutSucceeds('failure', 0.99)).toBe(false);
  });

  it('labels the status like the upstream template', () => {
    expect(checkoutStatusLabel(null)).toBe('');
    expect(checkoutStatusLabel('failed')).toBe('Checkout failed.');
    expect(checkoutStatusLabel('successful')).toBe('Checkout successful.');
  });
});
