import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../tmp/advent-07-reatom-issue-search-e2e',
  use: { baseURL: 'http://127.0.0.1:4247', browserName: 'chromium' },
  webServer: {
    command: 'npx vite preview --config vite.config.ts --host 127.0.0.1',
    url: 'http://127.0.0.1:4247',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
