import { expect, test, type Page } from '@playwright/test';

const productRows = (page: Page) =>
  page.getByTestId('product-list').locator('li');
const stock = (page: Page) => page.getByTestId('stock');
const cartRows = (page: Page) => page.getByTestId('cart-list').locator('li');
const total = (page: Page) => page.getByTestId('cart-total');
const status = (page: Page) => page.getByTestId('checkout-status');
const checkout = (page: Page) => page.getByRole('button', { name: 'Checkout' });
const addToCart = (page: Page, index: number) =>
  productRows(page)
    .nth(index)
    .getByRole('button', { name: 'Add to cart' })
    .click();

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('a refused checkout empties the cart at once, then rolls it back', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  await page.goto('/#/shop?checkout=failure');
  await expect(
    page.getByRole('heading', { name: 'Panier optimiste', level: 1 }),
  ).toBeVisible();
  await expect(productRows(page)).toHaveCount(3);
  await expect(page.getByLabel('Serveur simulé')).toHaveValue('failure');
  await expect(checkout(page)).toBeDisabled();

  await addToCart(page, 0);
  await addToCart(page, 1);
  await addToCart(page, 1);
  await expect(stock(page)).toHaveText(['stock 1', 'stock 8', 'stock 5']);
  await expect(cartRows(page)).toHaveText([
    'iPad 4 Mini - $500.01 x 1',
    'H&M T-Shirt White - $10.99 x 2',
  ]);
  await expect(total(page)).toHaveText('Total: $521.99');
  await page.screenshot({
    path: testInfo.outputPath('cart-filled.png'),
    fullPage: true,
  });

  // Slow the simulated server down so the optimistic state can be observed.
  await page.clock.install();
  await checkout(page).click();
  await expect(cartRows(page)).toHaveCount(0);
  await expect(page.getByTestId('checkout-pending')).toBeVisible();
  await expect(stock(page)).toHaveText(['stock 1', 'stock 8', 'stock 5']);
  await page.screenshot({
    path: testInfo.outputPath('checkout-pending.png'),
    fullPage: true,
  });
  await page.clock.runFor(150);

  await expect(status(page)).toHaveText('Checkout failed.');
  await expect(cartRows(page)).toHaveText([
    'iPad 4 Mini - $500.01 x 1',
    'H&M T-Shirt White - $10.99 x 2',
  ]);
  await expect(stock(page)).toHaveText(['stock 1', 'stock 8', 'stock 5']);
  await page.screenshot({
    path: testInfo.outputPath('rolled-back.png'),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test('an accepted checkout keeps the cart empty and the sold stock', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto('/#/shop');
  await expect(productRows(page)).toHaveCount(3);
  await page.getByLabel('Serveur simulé').selectOption('success');
  await expect(page).toHaveURL(/checkout=success/);

  await addToCart(page, 0);
  await addToCart(page, 0);
  await expect(
    productRows(page).nth(0).getByRole('button', { name: 'Add to cart' }),
  ).toBeDisabled();
  await checkout(page).click();

  await expect(status(page)).toHaveText('Checkout successful.');
  await expect(cartRows(page)).toHaveCount(0);
  await expect(page.getByTestId('cart-empty')).toBeVisible();
  await expect(stock(page)).toHaveText(['stock 0', 'stock 10', 'stock 5']);

  // The next add clears the status, like `setCheckoutStatus(null)`.
  await addToCart(page, 2);
  await expect(status(page)).toHaveText('');
  expect(errors).toEqual([]);
});
