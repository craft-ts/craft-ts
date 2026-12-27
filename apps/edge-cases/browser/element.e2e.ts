import { expect } from '@playwright/test';
import { hydrate, openCase, test } from './open';

test('focusOnMount focuses its element when the page is resumed', async ({
  page,
}) => {
  await openCase(page, 'focus');
  await expect(page.locator('#target')).not.toBeFocused();

  expect(await hydrate(page)).toBe(0);

  await expect(page.locator('#target')).toBeFocused();
  // Resuming must not move the page under the person.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('focusOnMount leaves a focus taken before the page is resumed', async ({
  page,
}) => {
  await openCase(page, 'focus');
  await page.locator('#other').focus();

  await hydrate(page);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );

  await expect(page.locator('#other')).toBeFocused();
});
