import { defineConfig, devices } from '@playwright/test';

/**
 * The attestation proof needs a real layout engine: jsdom returns zeroes for
 * every box and does not read `@layer`, so a digest taken there would attest
 * nothing. No `webServer` either — the production build is served from
 * memory, so the suite runs without a port.
 */
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  reporter: [['list']],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
