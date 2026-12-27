import { expect, type FrameLocator, type Page } from '@playwright/test';
import { openCase, test } from './open';

type Message = Readonly<Record<string, unknown>> & { type: string };

declare global {
  interface Window {
    received: Message[];
    matchMediaCalls: number;
  }
}

/** A dashboard page holding the application in an iframe, as the real one. */
async function embed(page: Page, query: string): Promise<FrameLocator> {
  await openCase(page, 'markup');
  await page.evaluate((src) => {
    window.received = [];
    window.addEventListener('message', (event) => {
      if (event.data?.channel === 'craft-debug-replay')
        window.received.push(event.data);
    });
    const frame = document.createElement('iframe');
    frame.id = 'app';
    frame.style.cssText = 'width:100%;height:400px;border:0';
    frame.src = src;
    document.body.replaceChildren(frame);
  }, `/case/replayed${query}`);
  const handle = await page.locator('#app').elementHandle();
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error('The application frame did not load.');
  await frame.waitForFunction(() => typeof window.hydrate === 'function');
  expect(await frame.evaluate(() => window.hydrate())).toBe(0);
  return page.frameLocator('#app');
}

const send = (page: Page, data: Record<string, unknown>) =>
  page.evaluate((message) => {
    document
      .querySelector('iframe')
      ?.contentWindow?.postMessage(
        { channel: 'craft-debug-replay', ...message },
        location.origin,
      );
  }, data);

const received = (page: Page, type: string) =>
  page.evaluate(
    (kind) => window.received.filter((message) => message.type === kind),
    type,
  );

async function step(page: Page): Promise<void> {
  const before = (await received(page, 'step')).length;
  await send(page, { type: 'step' });
  await expect
    .poll(async () => (await received(page, 'step')).length)
    .toBe(before + 1);
  expect(await received(page, 'error')).toEqual([]);
}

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
  await page.setViewportSize({ width: 400, height: 600 });
  let app = await embed(page, '');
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
  await send(page, { type: 'export' });
  await expect
    .poll(async () => (await received(page, 'export')).length)
    .toBe(1);
  const [exported] = await received(page, 'export');
  const session = String(exported?.['session']);
  expect(session).toContain('craft-browser');

  // Replay: this browser is light and wide.
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1000, height: 600 });
  app = await embed(page, '?craft-debug-replay=1');
  await expect(scheme()).toHaveText('light');
  await expect(narrow()).toHaveText('false');
  await send(page, { type: 'start', session });
  await expect
    .poll(async () =>
      (await received(page, 'status')).map((message) => message['status']),
    )
    .toContain('ready');

  await step(page);
  await expect(scheme()).toHaveText('dark');
  await expect(narrow()).toHaveText('true');
  await step(page);
  await expect(scheme()).toHaveText('light');
  await expect(narrow()).toHaveText('true');
  const frame = page.frames()[1];
  expect(await frame?.evaluate(() => window.matchMediaCalls)).toBe(0);
  await step(page);
  await expect(scheme()).toHaveText('dark');
  expect(await received(page, 'difference')).toEqual([]);
});
