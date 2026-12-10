import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  outputDir: '../../tmp/advent-04-xstate-undo-redo-e2e',
  use: { baseURL: 'http://127.0.0.1:4244', browserName: 'chromium' },
  webServer: {
    command: 'npx vite preview --config vite.config.ts --host 127.0.0.1',
    url: 'http://127.0.0.1:4244',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
