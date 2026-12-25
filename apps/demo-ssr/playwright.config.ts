import { defineConfig, devices } from '@playwright/test';
import { nxE2EPreset } from '@nx/playwright/preset';
import { workspaceRoot } from '@nx/devkit';
import { fileURLToPath } from 'node:url';

const baseURL = process.env['BASE_URL'] || 'http://localhost:4310';

export default defineConfig({
  ...nxE2EPreset(fileURLToPath(import.meta.url), { testDir: './e2e' }),
  workers: 1,
  use: { baseURL, trace: 'on-first-retry' },
  webServer: process.env['BASE_URL']
    ? undefined
    : {
        command:
          'npx vite --config apps/demo-ssr/vite.config.ts --port 4310 --strictPort',
        url: 'http://localhost:4310',
        reuseExistingServer: false,
        cwd: workspaceRoot,
      },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
