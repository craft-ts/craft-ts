import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const extension = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../dist/packages/devtools-extension',
);

/**
 * A page that installs a hook shaped like `@craft-ts/core/devtools` once it
 * "starts", after the extension's scripts ran, as an application does.
 */
const FIXTURE = `<!doctype html><title>Fixture</title><script>
  let count = 1;
  const listeners = new Set();
  const primitives = () => [
    { id: 'service:Cart#1 / state:count#1', kind: 'state', name: 'count',
      hostTags: ['service:Cart#1'], value: count },
    { id: 'component:Checkout#2 / query:products#1', kind: 'query', name: 'products',
      hostTags: ['component:Checkout#2'], value: [{ id: 'p1' }], status: 'resolved' },
  ];
  setTimeout(() => {
    window.__CRAFT_DEVTOOLS__ = {
      version: 1,
      inspect: () => ({ primitives: primitives() }),
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    };
  }, 200);
  window.addOne = () => { count += 1; listeners.forEach((l) => l('service:Cart#1 / state:count#1')); };
</script>`;

let context: BrowserContext;
let worker: Worker;

test.beforeAll(async () => {
  test.skip(
    !existsSync(resolve(extension, 'manifest.json')),
    'Run nx build devtools-extension first.',
  );
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker'));
});

test.afterAll(async () => {
  await context?.close();
});

/** Opens the panel on the tab showing `page`, as an extension page. */
async function openPanel(page: Page): Promise<Page> {
  await page.bringToFront();
  const [tab] = await worker.evaluate(() =>
    chrome.tabs.query({ active: true }),
  );
  const tabId = tab?.id;
  expect(tabId).toEqual(expect.any(Number));
  const extensionId = new URL(worker.url()).host;
  const panel = await context.newPage();
  await panel.goto(
    `chrome-extension://${extensionId}/panel.html?tabId=${tabId}`,
  );
  return panel;
}

test('shows the primitives of a page and follows their changes', async () => {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.route('http://craft.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: FIXTURE }),
  );
  await page.goto('http://craft.test/cart');
  const panel = await openPanel(page);

  const count = panel.locator(
    '[data-role="tree-row"][data-key="service:Cart#1 / state:count"]',
  );
  // The page starts its application after the extension's scripts ran.
  await expect(count.locator('[data-role="preview"]')).toHaveText('1', {
    timeout: 15_000,
  });
  await expect(panel.locator('[data-role="url"]')).toHaveText(
    'http://craft.test/cart',
  );

  await page.evaluate(() => (window as unknown as { addOne(): void }).addOne());
  await expect(count.locator('[data-role="preview"]')).toHaveText('2');
  await expect(panel.locator('[data-role="event"]').first()).toContainText(
    'changed',
  );

  await count.click();
  await expect(panel.locator('[data-role="value"]')).toHaveText('2');
  await panel.close();
});

test('lists the services and primitives of the demo', async () => {
  const url = process.env['CRAFT_DEVTOOLS_DEMO_URL'];
  test.skip(
    !url,
    'Set CRAFT_DEVTOOLS_DEMO_URL to a running `nx serve demo` (development).',
  );
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(url!);
  const panel = await openPanel(page);
  await expect(panel.locator('[data-role="tree-row"]').first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(panel.locator('[data-role="status"]')).toBeHidden();
});
