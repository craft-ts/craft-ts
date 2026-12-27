import { expect } from '@playwright/test';
import { test } from './open';
import {
  embed,
  exportSession,
  received,
  resizeFrame,
  startReplay,
  step,
  stepThrough,
} from './replay-dashboard';

test('media queries recorded in a browser replay against one that disagrees', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.matchMediaCalls = 0;
    const native = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      window.matchMediaCalls += 1;
      return native(query);
    };
  });

  // Record: dark and narrow, then light, then dark again.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1000, height: 700 });
  let app = await embed(page, 'replayed');
  const scheme = () => app.locator('#scheme');
  const narrow = () => app.locator('#narrow');
  await expect(scheme()).toHaveText('dark');
  await expect(narrow()).toHaveText('true');
  await app.locator('#tap').click();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(scheme()).toHaveText('light');
  await app.locator('#tap').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(scheme()).toHaveText('dark');
  await app.locator('#tap').click();
  const session = await exportSession(page);
  expect(session).toContain('craft-browser');

  // Replay: this browser is light, and the frame is wide.
  await page.emulateMedia({ colorScheme: 'light' });
  app = await embed(page, 'replayed?craft-debug-replay=1', {
    width: 900,
    height: 500,
  });
  await expect(scheme()).toHaveText('light');
  await expect(narrow()).toHaveText('false');
  await startReplay(page, session);

  await step(page);
  await expect(scheme()).toHaveText('dark');
  await expect(narrow()).toHaveText('true');
  await step(page);
  await expect(scheme()).toHaveText('light');
  await expect(narrow()).toHaveText('true');
  expect(await page.frames()[1]?.evaluate(() => window.matchMediaCalls)).toBe(
    0,
  );
  await step(page);
  await expect(scheme()).toHaveText('dark');
  expect(await received(page, 'difference')).toEqual([]);
});

test('the window size replays along the viewport steps, and agrees with them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  const first = { width: 400, height: 500 };
  let app = await embed(page, 'replayed', first);
  const size = () => app.locator('#size');
  await expect(size()).toHaveText('400x500');
  await app.locator('#tap').click();
  await resizeFrame(page, { width: 700, height: 300 });
  await expect(size()).toHaveText('700x300');
  await app.locator('#tap').click();
  const session = await exportSession(page);
  expect(session).toContain('window-size');

  // The replayed page opens at another size, which it must not keep showing.
  app = await embed(page, 'replayed?craft-debug-replay=1', {
    width: 900,
    height: 600,
  });
  await startReplay(page, session);
  // Steps are interactions and viewport changes: what each one shows depends
  // on the recording, so keep the sizes in the order they appeared.
  const sizes = await stepThrough(page, () => size().textContent());
  expect([...new Set(sizes)]).toEqual(['400x500', '700x300']);
  await expect(size()).toHaveText('700x300');
  // The recorded value and the window the dashboard resized say the same.
  await expect
    .poll(() =>
      page
        .frames()[1]
        ?.evaluate(() => `${window.innerWidth}x${window.innerHeight}`),
    )
    .toBe('700x300');
  expect(await received(page, 'viewport-step')).not.toEqual([]);
  expect(await received(page, 'difference')).toEqual([]);
});
