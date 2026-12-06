import { expect, test } from '@playwright/test';

test('adds a descendant, then prunes the whole branch without resetting its sibling', async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Tree View', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Registre normalisé', level: 2 }),
  ).toBeVisible();
  await expect(page.locator('[data-tree-node]')).toHaveCount(7);
  await expect(page.getByRole('status')).toHaveText(
    '7 entrées dans le registre',
  );
  await expect(
    page
      .locator('[data-tree-node="0"]')
      .getByRole('button', { name: /Supprimer/ }),
  ).toHaveCount(0);
  const sibling = page.locator('[data-tree-node="4"]');
  await sibling
    .getByRole('button', { name: 'Incrémenter le compteur de #4' })
    .click();
  await expect(sibling.getByTestId('counter')).toHaveText('1');
  await page.getByRole('button', { name: 'Ajouter un enfant à #2' }).click();
  await expect(page.locator('[data-tree-node="7"]')).toContainText('parent #2');
  await expect(
    page.locator('[data-tree-node="7"]').getByTestId('counter'),
  ).toHaveText('0');
  await expect(page.getByRole('status')).toHaveText(
    '8 entrées dans le registre',
  );
  await page.screenshot({
    path: testInfo.outputPath('before-pruning.jpg'),
    type: 'jpeg',
    quality: 82,
    fullPage: true,
  });
  await page
    .getByRole('button', { name: 'Supprimer la branche #1', exact: true })
    .click();
  for (const id of [1, 2, 3, 7])
    await expect(page.locator(`[data-tree-node="${id}"]`)).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText(
    '4 entrées dans le registre',
  );
  await expect(sibling.getByTestId('counter')).toHaveText('1');
  await page.screenshot({
    path: testInfo.outputPath('after-pruning.jpg'),
    type: 'jpeg',
    quality: 82,
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Ajouter un enfant à #4' }).click();
  await expect(page.locator('[data-tree-node="8"]')).toContainText('parent #4');
  expect(errors).toEqual([]);
});

test('opens the 1,000-entry variant and switches back to a clean demo', async ({
  page,
}) => {
  await page.goto('/#/tree');
  await page.getByRole('button', { name: 'Arbre (1 000)' }).click();
  await expect(page.getByRole('status')).toHaveText(
    '1000 entrées dans le registre',
  );
  await expect(page.locator('[data-tree-node]')).toHaveCount(1_000);
  await page.getByRole('button', { name: 'Démo (7)' }).click();
  await expect(page.locator('[data-tree-node]')).toHaveCount(7);
  await expect(page.getByRole('status')).toHaveText(
    '7 entrées dans le registre',
  );
});
