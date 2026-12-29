import { expect, test, type Page } from '@playwright/test';

/** Holds the JavaScript of a page back, as a slow network does. */
async function holdPage(page: Page, file: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/client/${file}.ts*`, async (route) => {
    await released;
    await route.continue();
  });
  return release;
}

const pending = (page: Page) => page.locator('a[data-status="pending"]');

test('seuls les liens vers le produit attendu sont en attente', async ({
  page,
}) => {
  await page.goto('/catalogue');
  const release = await holdPage(page, 'product-page');
  const links = page.locator('main a[href^="/produit/"]');
  await expect.poll(() => links.count()).toBeGreaterThan(1);
  await expect(pending(page)).toHaveCount(0);

  // Plusieurs liens portent le même nom : l'adresse les départage.
  const address = await links.first().getAttribute('href');
  const sameAddress = await page.locator(`a[href="${address}"]`).count();
  await links.first().click();
  await expect(pending(page)).toHaveCount(sameAddress);
  for (const link of await pending(page).all())
    await expect(link).toHaveAttribute('href', address!);

  release();
  await expect(
    page.locator('.product-layout h1, .product-layout h2').first(),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${address}$`));
  await expect(pending(page)).toHaveCount(0);
});

test('un retour en attente marque le lien « retour » cliqué', async ({
  page,
}) => {
  await page.goto('/catalogue');
  await page.locator('main a[href^="/produit/"]').first().click();
  const back = page.locator('a.back-link');
  await expect(back).toBeVisible();

  // Rechargée, la page n'a plus le code de la boutique.
  await page.reload();
  await expect(back).toBeVisible();
  const release = await holdPage(page, 'catalogue-page');
  await back.click();
  await expect(back).toHaveAttribute('data-status', 'pending');

  release();
  await expect(page).toHaveURL(/\/catalogue$/);
  await expect(page.locator('main a[href^="/produit/"]').first()).toBeVisible();
  await expect(pending(page)).toHaveCount(0);
});
