import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../tmp/advent-08-redux-saga-real-world-e2e',
  use: { baseURL: 'http://127.0.0.1:4248', browserName: 'chromium' },
  webServer: {
    command: 'npx vite preview --config vite.config.ts --host 127.0.0.1',
    url: 'http://127.0.0.1:4248',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
