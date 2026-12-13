import { expect, test, type Page } from '@playwright/test';

const box = (page: Page, name: string) =>
  page.getByTestId('box').filter({ hasText: new RegExp(`^${name}$`) });

async function openBoxes(page: Page) {
  await page.goto('/#/boxes');
  await expect(
    page.getByRole('heading', { name: 'Boîtes synchronisées par patchs' }),
  ).toBeVisible();
  await expect(page.getByTestId('box')).toHaveCount(2);
}

async function dragRotterdam(page: Page) {
  const bounds = await box(page, 'Rotterdam').boundingBox();
  if (!bounds) throw new Error('Rotterdam is not on screen');
  const x = bounds.x + 20;
  const y = bounds.y + 20;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 120, y + 60, { steps: 6 });
  await page.mouse.up();
}

async function left(page: Page) {
  return box(page, 'Rotterdam').evaluate((node) => getComputedStyle(node).left);
}

test('does not send past patches to a tab that connects after the drag', async ({
  context,
}) => {
  // This is deliberately not the live-sync assertion in boxes-sync.spec.ts:
  // the second page is opened after the gesture and has no recorded action stream.
  const source = await context.newPage();
  await openBoxes(source);
  await dragRotterdam(source);
  await expect.poll(() => left(source)).toBe('220px');

  const fresh = await context.newPage();
  await openBoxes(fresh);
  await expect(box(fresh, 'Rotterdam')).toBeVisible();
  expect(await left(fresh)).toBe('100px');
  await expect(fresh.getByTestId('journal-summary')).toHaveText(
    '0 envoyé(s) · 0 reçu(s)',
  );
});
