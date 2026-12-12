import { expect, test, type Page } from '@playwright/test';

const box = (page: Page, name: string) =>
  page.getByTestId('box').filter({ hasText: new RegExp(`^${name}$`) });
const summary = (page: Page) => page.getByTestId('journal-summary');
const arrows = (page: Page) => page.getByTestId('arrow');

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function openTab(page: Page) {
  await page.goto('/#/boxes');
  await expect(
    page.getByRole('heading', {
      name: 'Boîtes synchronisées par patchs',
      level: 1,
    }),
  ).toBeVisible();
  await expect(page.getByTestId('box')).toHaveCount(2);
}

async function left(page: Page, name: string) {
  return box(page, name).evaluate((node) =>
    getComputedStyle(node).getPropertyValue('left'),
  );
}

test('two tabs share every patch, live, without echo', async ({
  context,
}, testInfo) => {
  const a = await context.newPage();
  const b = await context.newPage();
  const errors = [...collectErrors(a), ...collectErrors(b)];
  await openTab(a);
  await openTab(b);
  await expect(arrows(b)).toHaveCount(1);
  expect(await left(b, 'Rotterdam')).toBe('100px');

  // Drag Rotterdam in A: B follows while the pointer is still down.
  const start = await box(a, 'Rotterdam').boundingBox();
  if (!start) throw new Error('Rotterdam is not on screen');
  const [x, y] = [start.x + 20, start.y + 20];
  await a.mouse.move(x, y);
  await a.mouse.down();
  await a.mouse.move(x + 60, y + 30, { steps: 6 });
  await expect.poll(() => left(b, 'Rotterdam')).toBe('160px');
  await a.mouse.move(x + 120, y + 60, { steps: 6 });
  await expect.poll(() => left(b, 'Rotterdam')).toBe('220px');
  await b.screenshot({
    path: testInfo.outputPath('tab-b-during-drag.png'),
    fullPage: true,
  });
  await a.mouse.up();
  await expect(summary(b)).toContainText('0 envoyé(s)');

  // Select in A, rename in B: the selection and the caption are shared.
  await box(a, 'Bratislava').click();
  await expect(box(b, 'Bratislava')).toHaveAttribute(
    'data-boxLook',
    'selected',
  );
  const caption = b.getByRole('textbox', { name: 'Caption' });
  await expect(caption).toHaveValue('Bratislava');
  await caption.fill('Wien');
  await expect(box(a, 'Wien')).toBeVisible();
  await expect(a.getByRole('textbox', { name: 'Caption' })).toHaveValue('Wien');

  // Ctrl (⌘) + click on A's canvas: a new box, linked from the selection.
  await a
    .getByRole('button', { name: /^Toile/ })
    .click({ modifiers: ['ControlOrMeta'], position: { x: 420, y: 420 } });
  await expect(box(b, 'Hi\\.')).toBeVisible();
  await expect(box(b, 'Hi\\.')).toHaveAttribute('data-boxLook', 'selected');
  await expect(arrows(b)).toHaveCount(2);

  // The `!` button in B: one message, forty patches, applied by A.
  await b.getByRole('button', { name: /20 boîtes au hasard/ }).click();
  await expect(a.getByTestId('box')).toHaveCount(23);
  await expect(arrows(a)).toHaveCount(22);

  // No echo: each tab counts only its own actions as sent.
  await expect(summary(a)).toHaveText(/^(\d+) envoyé\(s\) · 2 reçu\(s\)$/);
  await expect(summary(b)).toHaveText(/^2 envoyé\(s\) · \d+ reçu\(s\)$/);
  const sentByA = Number(
    /^(\d+)/.exec((await summary(a).textContent()) ?? '')?.[1],
  );
  await expect(summary(b)).toHaveText(`2 envoyé(s) · ${sentByA} reçu(s)`);

  await a.screenshot({
    path: testInfo.outputPath('tab-a-after.png'),
    fullPage: true,
  });
  await b.screenshot({
    path: testInfo.outputPath('tab-b-after.png'),
    fullPage: true,
  });
  expect(errors).toEqual([]);
});

test('a reloaded tab starts from the initial canvas', async ({ page }) => {
  // Upstream keeps no history on the relay: a new client sees its own store.
  await openTab(page);
  await expect(summary(page)).toHaveText('0 envoyé(s) · 0 reçu(s)');
});
