import { defineConfig } from '@playwright/test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

/**
 * Loads the built extension (`nx build devtools-extension`) into Chromium.
 * The browser is launched by the test itself: an extension needs a
 * persistent context.
 */
export default defineConfig({
  testDir: resolve(root, 'e2e'),
  outputDir: resolve(
    root,
    '../../dist/.playwright/packages/devtools-extension',
  ),
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
});
