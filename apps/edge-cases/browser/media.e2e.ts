import { expect } from '@playwright/test';
import { hydrate, nodesOf, openCase, test } from './open';

test('media sources render the server value, resume, then follow the browser', async ({
  page,
}) => {
  // A browser that disagrees with both server values.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 400, height: 600 });
  await openCase(page, 'media');
  const scheme = page.locator('#scheme');
  const narrow = page.locator('#narrow');

  await expect(scheme).toHaveText('light');
  await expect(narrow).toHaveText('false');
  const before = await nodesOf(page);

  expect(await hydrate(page)).toBe(0);

  await expect(scheme).toHaveText('dark');
  await expect(narrow).toHaveText('true');
  expect(
    await before.evaluate((nodes) => nodes.every((node) => node.isConnected)),
  ).toBe(true);

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(scheme).toHaveText('light');
  await page.setViewportSize({ width: 800, height: 600 });
  await expect(narrow).toHaveText('false');
});
