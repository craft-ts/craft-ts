import { expect, test, type Page } from '@playwright/test';

/** How many of each tag the head holds: a duplicate is what would show. */
const tags = (page: Page) =>
  page.evaluate(() => ({
    title: document.head.querySelectorAll('title').length,
    description: document.head.querySelectorAll('meta[name="description"]')
      .length,
    canonical: document.head.querySelectorAll('link[rel="canonical"]').length,
    jsonLd: document.head.querySelectorAll('script[type="application/ld+json"]')
      .length,
    ogType: document.head.querySelectorAll('meta[property="og:type"]').length,
    ogTitle: document.head.querySelectorAll('meta[property="og:title"]').length,
    ogDescription: document.head.querySelectorAll(
      'meta[property="og:description"]',
    ).length,
    ogUrl: document.head.querySelectorAll('meta[property="og:url"]').length,
  }));

/** What each page has of Open Graph. */
const og = { ogType: 1, ogTitle: 1, ogDescription: 1, ogUrl: 1 };

const ogMeta = (page: Page, property: string) =>
  page.locator(`head meta[property="og:${property}"]`);

const canonical = (page: Page) => page.locator('head link[rel="canonical"]');

test('the head follows the page, without a duplicate', async ({
  page,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page.locator('h1')).toBeVisible();
  // Hydrated once the typecheck badge of the browser entry is there.
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveTitle('SSR lab · CraftTS');
  expect(await tags(page)).toEqual({
    title: 1,
    description: 1,
    canonical: 1,
    jsonLd: 1,
    ...og,
  });
  // Lost by a document load: the navigations below are the router's.
  await page.evaluate(() => document.body.setAttribute('data-same', 'true'));

  await page.getByRole('link', { name: '01 · statique' }).click();
  await expect(page).toHaveTitle('Rendu statique · SSR lab');
  await expect(canonical(page)).toHaveAttribute('href', `${baseURL}/static`);
  await expect(ogMeta(page, 'url')).toHaveAttribute(
    'content',
    `${baseURL}/static`,
  );
  await expect(ogMeta(page, 'title')).toHaveAttribute(
    'content',
    'Rendu statique · SSR lab',
  );
  expect(await tags(page)).toEqual({
    title: 1,
    description: 1,
    canonical: 1,
    jsonLd: 0,
    ...og,
  });

  await page.goBack();
  await expect(page).toHaveTitle('SSR lab · CraftTS');
  await expect(canonical(page)).toHaveAttribute('href', `${baseURL}/`);
  await expect(ogMeta(page, 'url')).toHaveAttribute('content', `${baseURL}/`);
  expect(await tags(page)).toEqual({
    title: 1,
    description: 1,
    canonical: 1,
    jsonLd: 1,
    ...og,
  });

  await page.getByRole('link', { name: 'Ancienne adresse' }).click();
  await expect(page).toHaveURL(`${baseURL}/static`);
  await expect(page).toHaveTitle('Rendu statique · SSR lab');
  expect(await tags(page)).toEqual({
    title: 1,
    description: 1,
    canonical: 1,
    jsonLd: 0,
    ...og,
  });
  await expect(page.locator('body')).toHaveAttribute('data-same', 'true');
  expect(errors).toEqual([]);
});
