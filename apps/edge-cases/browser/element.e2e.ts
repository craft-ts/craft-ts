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

test('elementSize follows a size its own handler changes, without looping', async ({
  page,
}) => {
  await openCase(page, 'size');
  // A ResizeObserver loop is reported to `error`, not thrown in the page.
  const errors = await page.evaluateHandle(() => {
    const messages: string[] = [];
    window.addEventListener('error', (event) => messages.push(event.message));
    return messages;
  });
  await expect(page.locator('#measured')).toHaveText('none');

  await hydrate(page);

  await expect(page.locator('#measured')).toHaveText('260x20');
  await page.locator('#box').evaluate((box) => {
    box.style.width = '50px';
  });
  await expect(page.locator('#measured')).toHaveText('260x20');
  expect(await errors.jsonValue()).toEqual([]);
});

test('elementVisibility follows an element inside its scroll box', async ({
  page,
}) => {
  await openCase(page, 'visibility');
  const seen = page.locator('#seen');
  const scrollTo = (top: number) =>
    page.locator('#scroller').evaluate((box, value) => {
      box.scrollTop = value;
    }, top);
  await expect(seen).toHaveText('none');

  await hydrate(page);

  await expect(seen).toHaveText('false');
  await scrollTo(250);
  await expect(seen).toHaveText('true');
  await scrollTo(0);
  await expect(seen).toHaveText('false');
});

test('reachEnd loads once, waits, then fills only while the end is in view', async ({
  page,
}) => {
  await openCase(page, 'reachEnd');
  const calls = page.locator('#calls');
  const settle = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );

  await hydrate(page);

  // Two rows do not fill the box: the end is in view, once.
  await expect(calls).toHaveText('1');
  await settle();
  await expect(calls).toHaveText('1');

  // Four rows still do not: the next load is asked for.
  await page.locator('#arrive').click();
  await expect(calls).toHaveText('2');

  // Eight rows overflow it: the end left the view, no further load.
  await page.locator('#arrive').click();
  await expect(page.locator('.row')).toHaveCount(8);
  await settle();
  await settle();
  await expect(calls).toHaveText('2');

  await page.locator('#scroller').evaluate((box) => {
    box.scrollTop = box.scrollHeight;
  });
  await expect(calls).toHaveText('3');
});

test('dismissable closes nested menus one Escape at a time', async ({
  page,
}) => {
  await openCase(page, 'dismiss');
  await hydrate(page);
  const state = page.locator('#state');
  await expect(state).toHaveText('true true');

  await page.keyboard.press('Escape');
  await expect(state).toHaveText('true false');
  await page.keyboard.press('Escape');
  await expect(state).toHaveText('false false');
});

test('dismissable keeps a menu whose pressed node removes itself', async ({
  page,
}) => {
  await openCase(page, 'dismiss');
  await hydrate(page);
  const state = page.locator('#state');

  // By coordinates: a click on a locator retries once its node is gone.
  const box = await page.locator('#item').boundingBox();
  if (!box) throw new Error('#item has no box');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await expect(page.locator('#item')).toHaveCount(0);
  // The press was in the menu: only the submenu above it is dismissed.
  await expect(state).toHaveText('true false');
  await page.locator('#outside').click();
  await expect(state).toHaveText('false false');
});

// The limit, stated as a test: an iframe is another document.
test('dismissable does not see a press inside an iframe', async ({ page }) => {
  await openCase(page, 'dismiss');
  await hydrate(page);

  await expect(
    page.frameLocator('#frame').locator('craft-root'),
  ).toBeAttached();
  await page.locator('#frame').click();

  await expect(page.locator('#state')).toHaveText('true true');
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('dismissable closes on a tap outside', async ({ page }) => {
    await openCase(page, 'dismiss');
    await hydrate(page);

    // Plain text: not a control, which is where mobile Safari differs.
    await page.locator('#state').tap();

    await expect(page.locator('#state')).toHaveText('false false');
  });
});
