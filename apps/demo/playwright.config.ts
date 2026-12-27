import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';
import { workspaceRoot } from '@nx/devkit';
import { fileURLToPath } from 'node:url';

// A port of its own, and no reuse below: a server left on 3000, maybe by
// another branch, must not answer for this one. `layout-proofs` sets its own.
const port = Number(process.env['E2E_PORT'] || 4330);
// For CI, you may want to set BASE_URL to the deployed application.
const baseURL = process.env['BASE_URL'] || `http://localhost:${port}`;
const production = process.env['E2E_PRODUCTION'] === 'true';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// require('dotenv').config();

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  ...nxE2EPreset(fileURLToPath(import.meta.url), { testDir: './e2e' }),
  workers: 1,
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    baseURL,
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },
  /* Run your local dev server before starting the tests */
  webServer: process.env['BASE_URL']
    ? undefined
    : {
        // `E2E_SERVER=vite` (the `layout-proofs` target): the dev server alone,
        // without the typecheck watcher `nx serve` starts next to it.
        command:
          process.env['E2E_SERVER'] === 'vite'
            ? `npx vite --config apps/demo/vite.config.ts --port ${port} --strictPort`
            : production
              ? `npm run build:demo:production && NX_DAEMON=false npx nx serve-static demo --port ${port}`
              : `NX_DAEMON=false npx nx serve demo --port ${port}`,
        // The functional routes check what each action renders again.
        env:
          production || process.env['E2E_SERVER'] === 'vite'
            ? {}
            : { VITE_DEMO_TRACING: 'true' },
        url: baseURL,
        reuseExistingServer: false,
        cwd: workspaceRoot,
      },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },

    // Uncomment for mobile browsers support
    /* {
      name: 'Mobile Chrome',
      use: { ...devices['Pixel 5'] },
    },
    {
      name: 'Mobile Safari',
      use: { ...devices['iPhone 12'] },
    }, */

    // Uncomment for branded browsers
    /* {
      name: 'Microsoft Edge',
      use: { ...devices['Desktop Edge'], channel: 'msedge' },
    },
    {
      name: 'Google Chrome',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    } */
  ],
});
