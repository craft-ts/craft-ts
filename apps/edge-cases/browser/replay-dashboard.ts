// A page holding the application in an iframe and driving it, as the dashboard
// of the debug sessions does.
import { expect, type FrameLocator, type Page } from '@playwright/test';
import { openCase } from './open';

type Message = Readonly<Record<string, unknown>> & { type: string };

declare global {
  interface Window {
    received: Message[];
    matchMediaCalls: number;
    clipboardWrites: string[];
  }
}

type Size = Readonly<{ width: number; height: number }>;

export async function embed(
  page: Page,
  path: string,
  size: Size = { width: 400, height: 500 },
): Promise<FrameLocator> {
  await openCase(page, 'markup');
  await page.evaluate(
    ({ src, size }) => {
      window.received = [];
      const frame = document.createElement('iframe');
      frame.id = 'app';
      frame.allow = 'clipboard-write';
      const resize = (width: unknown, height: unknown) => {
        frame.style.cssText = `width:${width}px;height:${height}px;border:0`;
      };
      resize(size.width, size.height);
      window.addEventListener('message', (event) => {
        if (event.data?.channel !== 'craft-debug-replay') return;
        window.received.push(event.data);
        // What the dashboard does for a recorded viewport.
        if (event.data.type === 'viewport-step')
          resize(event.data.width, event.data.height);
      });
      frame.src = src;
      document.body.replaceChildren(frame);
    },
    { src: `/case/${path}`, size },
  );
  const handle = await page.locator('#app').elementHandle();
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error('The application frame did not load.');
  await frame.waitForFunction(() => typeof window.hydrate === 'function');
  expect(await frame.evaluate(() => window.hydrate())).toBe(0);
  return page.frameLocator('#app');
}

export const resizeFrame = (page: Page, { width, height }: Size) =>
  page.locator('#app').evaluate(
    (frame, size) => {
      frame.style.width = `${size.width}px`;
      frame.style.height = `${size.height}px`;
    },
    { width, height },
  );

const send = (page: Page, data: Record<string, unknown>) =>
  page.evaluate((message) => {
    document
      .querySelector('iframe')
      ?.contentWindow?.postMessage(
        { channel: 'craft-debug-replay', ...message },
        location.origin,
      );
  }, data);

export const received = (page: Page, type: string) =>
  page.evaluate(
    (kind) => window.received.filter((message) => message.type === kind),
    type,
  );

export async function exportSession(page: Page): Promise<string> {
  await send(page, { type: 'export' });
  await expect
    .poll(async () => (await received(page, 'export')).length)
    .toBe(1);
  const [exported] = await received(page, 'export');
  return String(exported?.['session']);
}

export async function startReplay(page: Page, session: string): Promise<void> {
  await send(page, { type: 'start', session });
  await expect
    .poll(async () =>
      (await received(page, 'status')).map((message) => message['status']),
    )
    .toContain('ready');
}

export async function step(page: Page): Promise<void> {
  const before = (await received(page, 'step')).length;
  await send(page, { type: 'step' });
  await expect
    .poll(async () => (await received(page, 'step')).length)
    .toBe(before + 1);
  expect(await received(page, 'error')).toEqual([]);
}

/** Plays every recorded step; `seen` reads the page after each one. */
export async function stepThrough<T>(
  page: Page,
  seen: () => Promise<T>,
): Promise<T[]> {
  const values: T[] = [];
  let remaining = true;
  while (remaining) {
    await step(page);
    values.push(await seen());
    const last = (await received(page, 'step')).at(-1);
    remaining = Number(last?.['index']) < Number(last?.['total']);
  }
  return values;
}
