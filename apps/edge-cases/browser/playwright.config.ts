import { workspaceRoot } from '@nx/devkit';
import { defineConfig, devices } from '@playwright/test';

// A port of its own, and no reuse: the page under test is this checkout's.
const port = 4340;
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: '.',
  // `*.e2e.ts`: neither Vitest nor the behaviour catalog reads them.
  testMatch: '*.e2e.ts',
  outputDir: `${workspaceRoot}/dist/.playwright/apps/edge-cases/browser`,
  workers: 1,
  // A test that passes on a second try has found something.
  retries: 0,
  forbidOnly: !!process.env['CI'],
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: `npx vite --config apps/edge-cases/browser/vite.config.ts --port ${port} --strictPort`,
    url: `${baseURL}/case/markup`,
    reuseExistingServer: false,
    cwd: workspaceRoot,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
