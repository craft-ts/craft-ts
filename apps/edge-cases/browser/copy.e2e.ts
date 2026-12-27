import { expect } from '@playwright/test';
import { test } from './open';
import {
  embed,
  exportSession,
  startReplay,
  stepThrough,
} from './replay-dashboard';

test.beforeEach(async ({ page, context, browserName }) => {
  // Chromium asks for a permission; Firefox and WebKit take the click.
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-write']);
  await page.addInitScript(() => {
    window.clipboardWrites = [];
    const clipboard = navigator.clipboard;
    const native = clipboard.writeText.bind(clipboard);
    clipboard.writeText = (text) => {
      // Every attempt, accepted or not: a replay must not even try.
      window.clipboardWrites.push(text);
      return native(text);
    };
  });
});

test('a click writes the real clipboard, a replay of it writes nothing', async ({
  page,
}) => {
  let app = await embed(page, 'copy');
  await app.locator('#copy').click();
  await expect(app.locator('#outcome')).toHaveText('resolved');
  const writes = () => page.frames()[1]?.evaluate(() => window.clipboardWrites);
  expect(await writes()).toEqual(['copied in a browser']);
  const session = await exportSession(page);
  expect(session).not.toContain('copied in a browser');

  app = await embed(page, 'copy?craft-debug-replay=1');
  await startReplay(page, session);
  // While the replay is under way, a person clicking on the page does run the
  // loader, which must not write. Once completed, the page is live again.
  await app.locator('#copy').click();
  await expect(app.locator('#outcome')).toHaveText('resolved');
  expect(await writes()).toEqual([]);
  await stepThrough(page, async () => undefined);
  await expect(app.locator('#outcome')).toHaveText('resolved');
  expect(await writes()).toEqual([]);
});
