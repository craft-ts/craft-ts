import type { Page } from '@playwright/test';
import { craftSession, expect, test } from './fixtures';

/** Holds the JavaScript of a page back, as a slow network does. */
async function holdPage(page: Page, file: string) {
  let release: (() => void) | undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/client/${file}.ts*`, async (route) => {
    await released;
    await route.continue();
  });
  return () => release?.();
}

/** The address of each link of the page, and whether its page is awaited. */
const links = (page: Page) =>
  page.getByRole('link').evaluateAll((all) =>
    all.map((link) => ({
      href: link.getAttribute('href') ?? '',
      pending: link.getAttribute('data-status') === 'pending',
    })),
  );
const pendingAddresses = async (page: Page) =>
  (await links(page)).filter((link) => link.pending).map(({ href }) => href);

const firstProduct = (page: Page) =>
  page.getByRole('main').getByRole('article').first().getByRole('link').first();

test(
  'seuls les liens vers le produit attendu sont en attente',
  {
    annotation: craftSession({ id: 'shop.pending-product', capture: 'none' }),
  },
  async ({ page }) => {
    await page.goto('/catalogue');
    const release = await holdPage(page, 'product-page');
    const link = firstProduct(page);
    await expect(link).toHaveAttribute('href', /^\/produit\//);
    expect(await pendingAddresses(page)).toEqual([]);

    // Plusieurs liens portent le même nom : l'adresse les départage.
    const address = (await link.getAttribute('href')) ?? '';
    const all = (await links(page)).map(({ href }) => href);
    expect(
      new Set(all.filter((href) => /^\/produit\//.test(href))).size,
    ).toBeGreaterThan(1);
    await link.click();
    await expect
      .poll(() => pendingAddresses(page))
      .toEqual(all.filter((href) => href === address));

    release();
    await expect(page).toHaveURL(new RegExp(`${address}$`));
    await expect(
      page.getByRole('link', { name: '← La boutique' }),
    ).toBeVisible();
    await expect.poll(() => pendingAddresses(page)).toEqual([]);
  },
);

test(
  'un retour en attente marque le lien « retour » cliqué',
  {
    annotation: craftSession({ id: 'shop.pending-back', capture: 'none' }),
  },
  async ({ page }) => {
    await page.goto('/catalogue');
    await firstProduct(page).click();
    const back = page.getByRole('link', { name: '← La boutique' });
    await expect(back).toBeVisible();

    // Rechargée, la page n'a plus le code de la boutique.
    await page.reload();
    await expect(back).toBeVisible();
    const release = await holdPage(page, 'catalogue-page');
    await back.click();
    await expect(back).toHaveAttribute('data-status', 'pending');

    release();
    await expect(page).toHaveURL(/\/catalogue$/);
    await expect(firstProduct(page)).toBeVisible();
    await expect.poll(() => pendingAddresses(page)).toEqual([]);
  },
);
