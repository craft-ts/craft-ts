import { expect, test as base, type Page } from '@playwright/test';
import type {} from './main';

/**
 * Fails on an exception of the page only. Console errors are left out: they
 * also report what the machine lacks, such as a dashboard that is not running.
 */
export const test = base.extend<{ pageFailures: void }>({
  pageFailures: [
    async ({ page }, use) => {
      const failures: string[] = [];
      page.on('pageerror', (error) => failures.push(String(error)));
      await use();
      expect(failures).toEqual([]);
    },
    { auto: true },
  ],
});

/** The server page, parsed by the browser and not yet hydrated. */
export async function openCase(page: Page, name: string): Promise<void> {
  await page.goto(`/case/${name}`);
  await page.waitForFunction(() => typeof window.hydrate === 'function');
}

export const hydrate = (page: Page) => page.evaluate(() => window.hydrate());

/** Every node under the root, kept to compare them after hydration. */
export const nodesOf = (page: Page) =>
  page.evaluateHandle(() => {
    const walker = document.createTreeWalker(
      document.querySelector('craft-root') as Element,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );
    const nodes: Node[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  });
