import { expect, test } from '@playwright/test';

test('counter transitions, delayed resets and automatic counting', async ({
  page,
}) => {
  await page.goto('/counter');
  const value = page.getByTestId('counter-value');
  const reset = page.locator('[data-craft-name="counter-reset"]');
  const toggle = page.locator('[data-craft-name="counter-auto-count"]');

  await expect(value).toHaveText('0');
  await page.locator('[data-craft-name="counter-add"]').click();
  await page.locator('[data-craft-name="counter-add"]').click();
  await page.locator('[data-craft-name="counter-subtract"]').click();
  await expect(value).toHaveText('1');
  await reset.click();
  await expect(reset).toBeDisabled();
  await expect(value).toHaveText('0', { timeout: 5000 });
  await expect(reset).toBeEnabled();
  await page.locator('[data-craft-name="counter-add"]').click();
  await reset.click();
  await expect(value).toHaveText('0', { timeout: 5000 });
  await expect(reset).toBeEnabled();

  await toggle.click();
  await expect(toggle).toHaveText('Stop');
  await expect(value).toHaveText('1', { timeout: 5000 });
  await toggle.click();
  await expect(toggle).toHaveText('Auto-count');
  await page.waitForTimeout(1200);
  await expect(value).toHaveText('1');
  await toggle.click();
  await expect(value).toHaveText('2', { timeout: 5000 });
});
