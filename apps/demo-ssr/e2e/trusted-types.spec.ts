import { expect, test } from '@playwright/test';
import { contentSecurityPolicy } from '@craft-ts/core/server';

/**
 * jsdom knows nothing of Trusted Types: only a browser tells whether a write
 * of the renderer, or of the head, would be refused in production.
 */
const trustedTypes = contentSecurityPolicy()
  .split('; ')
  .filter((directive) => directive.includes('trusted-types'))
  .join('; ');

test('the application writes nothing that Trusted Types refuse', async ({
  page,
}) => {
  const refused: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') refused.push(message.text());
  });
  page.on('pageerror', (error) => refused.push(error.message));
  // Vite serves the pages here, without the CSP of the production server.
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'content-security-policy': trustedTypes,
      },
    });
  });

  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.body.setAttribute('data-same', 'true'));

  // Sanitized HTML, written by the browser.
  await page.getByRole('link', { name: '01 · statique' }).click();
  await expect(page.locator('strong', { hasText: 'ne dépend pas' })).toHaveText(
    'ne dépend pas',
  );
  // JSON-LD, created again by the browser.
  await page.goBack();
  await expect(
    page.locator('head script[type="application/ld+json"]'),
  ).toHaveCount(1);
  await expect(page.locator('body')).toHaveAttribute('data-same', 'true');
  expect(refused).toEqual([]);

  // The directives do apply: anything else is refused.
  const raw = await page.evaluate(() => {
    try {
      document.createElement('div').innerHTML = '<b>raw</b>';
      return 'accepted';
    } catch {
      return 'refused';
    }
  });
  expect(raw).toBe('refused');
});
