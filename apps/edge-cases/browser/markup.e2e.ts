import { expect } from '@playwright/test';
import { NOTE } from './values';
import { hydrate, nodesOf, openCase, test } from './open';

test('the parser reads the fields and styles the server wrote', async ({
  page,
}) => {
  await openCase(page, 'markup');

  // Before any script of the application writes to them.
  await expect(page.locator('#note')).toHaveValue(NOTE);
  await expect(page.locator('#choice')).toHaveValue('b');
  await expect(page.locator('#styled')).toHaveCSS(
    'background-color',
    'rgb(1, 2, 3)',
  );
});

test('hydration keeps every parsed node', async ({ page }) => {
  await openCase(page, 'markup');
  const before = await nodesOf(page);
  // The parser added a section the template does not have.
  await expect(page.locator('tbody')).toHaveCount(1);

  expect(await hydrate(page)).toBe(0);

  // Elements and texts are the ones the parser made; only the `tbody` is gone.
  const lost = await before.evaluate((nodes) =>
    nodes
      .filter((node) => !node.isConnected)
      .map((node) => node.nodeName.toLowerCase()),
  );
  expect(lost).toEqual(['tbody']);
  const after = await nodesOf(page);
  const added = await after.evaluate(
    (nodes, previous) =>
      nodes.filter((node) => !previous.includes(node)).length,
    before,
  );
  expect(added).toBe(0);
});

test('a row added after hydration lands between the parsed rows', async ({
  page,
}) => {
  await openCase(page, 'markup');
  expect(await hydrate(page)).toBe(0);

  await page.locator('#insert').click();

  await expect(page.locator('td')).toHaveText(['1', '9', '2']);
  await expect(page.locator('tbody')).toHaveCount(0);
});

test('text written in a textarea and a style is read as text, then stays live', async ({
  page,
}) => {
  await openCase(page, 'texts');
  const area = page.locator('#text-area');
  const content = () =>
    page
      .locator('#styled-child > b')
      .evaluate((b) => getComputedStyle(b, '::after').content);

  // No marker in the field, and a selector the parser did not escape.
  await expect(area).toHaveValue('a > b');
  expect(await content()).toBe('"a > b"');

  expect(await hydrate(page)).toBe(0);
  await expect(area).toHaveValue('a > b');
  await page.locator('#edit').click();

  await expect(area).toHaveValue('c > d');
  await expect.poll(content).toBe('"c > d"');
});

test('what was typed before hydration stays and reaches the state', async ({
  page,
}) => {
  await openCase(page, 'early');
  await page.locator('#name').fill('typed name');
  await page.locator('#comment').fill('typed comment');

  expect(await hydrate(page)).toBe(0);

  await expect(page.locator('#name-state')).toHaveText('typed name');
  await expect(page.locator('#name')).toHaveValue('typed name');
  await expect(page.locator('#comment-state')).toHaveText('typed comment');
  await expect(page.locator('#comment')).toHaveValue('typed comment');
});

test('hydration keeps the focus, the selection and the scroll', async ({
  page,
}) => {
  await openCase(page, 'early');
  await page.locator('#name').evaluate((field: HTMLInputElement) => {
    field.focus();
    field.setSelectionRange(1, 3);
  });
  await page.locator('#scroll').evaluate((box) => (box.scrollTop = 120));

  expect(await hydrate(page)).toBe(0);

  await expect(page.locator('#name')).toBeFocused();
  expect(
    await page
      .locator('#name')
      .evaluate((field: HTMLInputElement) => [
        field.selectionStart,
        field.selectionEnd,
      ]),
  ).toEqual([1, 3]);
  expect(await page.locator('#scroll').evaluate((box) => box.scrollTop)).toBe(
    120,
  );
});

test('a moved row keeps its node, its focus and its selection', async ({
  page,
  browserName,
}) => {
  await openCase(page, 'rows');
  expect(await hydrate(page)).toBe(0);
  // Row 3 is one the list moves: to show 4 first, it moves 1, 2 and 3.
  const row = page.locator('[data-row="3"]');
  await row.fill('abcdef');
  await row.evaluate((field: HTMLInputElement) =>
    field.setSelectionRange(1, 3),
  );
  const node = await row.elementHandle();

  // Not a click: it would take the focus away.
  await page.locator('#move').dispatchEvent('click');

  await expect(page.locator('[data-row]').first()).toHaveAttribute(
    'data-row',
    '4',
  );
  expect(
    await row.evaluate((field, previous) => field === previous, node),
  ).toBe(true);
  // WebKit has no `moveBefore`: a moved node is removed, then inserted, and
  // loses the focus. The order and the node identity are still checked there.
  if (browserName === 'webkit') return;
  await expect(row).toBeFocused();
  expect(
    await row.evaluate((field: HTMLInputElement) => [
      field.selectionStart,
      field.selectionEnd,
    ]),
  ).toEqual([1, 3]);
});
