import { expect, test, type Page } from '@playwright/test';

/** The menu closes on a click: open it again to read a link. */
async function navLink(page: Page, path: string) {
  const panel = page.getByTestId('nav-panel');
  if (!(await panel.isVisible())) await page.getByTestId('nav-toggle').click();
  return panel.locator(`a[href="${path}"]`);
}

test('a nav link stays pending until its slow page is shown', async ({
  page,
}) => {
  await page.goto('/counter');
  await (await navLink(page, '/slow-page')).click();
  await expect(await navLink(page, '/slow-page')).toHaveAttribute(
    'data-status',
    'pending',
  );

  // Another navigation right away: the first link is cleared.
  await (await navLink(page, '/counter')).click();
  await expect(await navLink(page, '/slow-page')).not.toHaveAttribute(
    'data-status',
  );
  await expect(await navLink(page, '/counter')).not.toHaveAttribute(
    'data-status',
  );

  // Back to the page still loading: its link waits again.
  await page.goBack();
  await expect(page).toHaveURL(/\/slow-page$/);
  await expect(await navLink(page, '/slow-page')).toHaveAttribute(
    'data-status',
    'pending',
  );

  await expect(page.getByText('Slow page loaded')).toBeVisible({
    timeout: 15_000,
  });
  await expect(await navLink(page, '/slow-page')).not.toHaveAttribute(
    'data-status',
  );
});
