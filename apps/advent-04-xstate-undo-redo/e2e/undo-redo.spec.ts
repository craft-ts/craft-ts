import { expect, test, type Page } from '@playwright/test';

const field = (page: Page) => page.getByRole('textbox', { name: 'Texte' });
const status = (page: Page) => page.getByTestId('burst-status');
const past = (page: Page) => page.getByTestId('past-list').locator('li');
const future = (page: Page) => page.getByTestId('future-list').locator('li');
const undo = (page: Page) => page.getByRole('button', { name: 'Annuler' });
const redo = (page: Page) => page.getByRole('button', { name: 'Rétablir' });

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

test('a pause closes the burst, and undo and redo walk the history', async ({
  page,
}, testInfo) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Annuler / rétablir', level: 1 }),
  ).toBeVisible();
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();

  // Keystrokes closer together than the quiet period stay one burst.
  await field(page).pressSequentially('abc', { delay: 120 });
  await expect(status(page)).toContainText('editing');
  await expect(past(page)).toHaveText(['∅']);
  await expect(status(page)).toContainText('idle', { timeout: 3_000 });

  // The next keystroke, after the pause, opens a new entry.
  await field(page).pressSequentially('d');
  await expect(past(page)).toHaveText(['∅', 'abc']);
  await expect(field(page)).toHaveValue('abcd');
  await page.screenshot({
    path: testInfo.outputPath('editing.png'),
    fullPage: true,
  });
  await expect(status(page)).toContainText('idle', { timeout: 3_000 });

  await undo(page).click();
  await expect(field(page)).toHaveValue('abc');
  await expect(past(page)).toHaveText(['∅']);
  await expect(future(page)).toHaveText(['abcd']);
  await expect(redo(page)).toBeEnabled();

  await redo(page).click();
  await expect(field(page)).toHaveValue('abcd');
  await expect(future(page)).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('redone.png'),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
