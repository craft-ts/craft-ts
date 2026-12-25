import { expect, test, type Page } from '@playwright/test';

async function follow(page: Page, path: string) {
  const panel = page.getByTestId('nav-panel');
  if (!(await panel.isVisible())) await page.getByTestId('nav-toggle').click();
  await panel.locator(`a[href="${path}"]`).click();
}

/** Keeps the modules matching `url` waiting until the returned function runs. */
async function hold(page: Page, url: RegExp) {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(url, async (route) => {
    await released;
    await route.continue();
  });
  return () => release();
}

const LEFT_PAGE = /\/state-machine\/text-editor\.ts/;
const NEXT_ROUTES = /\/slow-page\.routes\.ts/;

test('a page left before it appeared never shows under the next address', async ({
  page,
}) => {
  const releaseLeftPage = await hold(page, LEFT_PAGE);
  const releaseNextRoutes = await hold(page, NEXT_ROUTES);
  const leftPage = page.getByText('State machine — declarative text editor');

  await page.goto('/counter');
  await follow(page, '/state-machine-text');
  await expect(page).toHaveURL(/\/state-machine-text$/);
  await follow(page, '/slow-page');
  await expect(page).toHaveURL(/\/slow-page$/);

  // The page left is ready now, while the next address still loads its routes.
  const arrived = page.waitForResponse(LEFT_PAGE);
  releaseLeftPage();
  await (await arrived).finished();
  await page.waitForTimeout(1000);
  await expect(leftPage).toHaveCount(0);

  releaseNextRoutes();
  await expect(page.getByText('Slow page loaded')).toBeVisible({
    timeout: 15_000,
  });

  // The page can still be opened: the check above looked for the right one.
  await follow(page, '/state-machine-text');
  await expect(leftPage).toBeVisible();
});
