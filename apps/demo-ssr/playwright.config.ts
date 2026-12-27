import { nxE2EPreset } from '@nx/playwright/preset';
import { workspaceRoot } from '@nx/devkit';
import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// Its own port: `nx serve demo-ssr` may already run on 4300.
const port = 4310;
const baseURL = process.env['BASE_URL'] || `http://localhost:${port}`;

/**
 * Left out of WebKit: it does not keep a `__Host-` cookie set over plain http,
 * so these posts without the server function are refused (403). Serving the
 * tests over HTTPS would bring them back.
 */
const NEEDS_HOST_COOKIE = [
  'envoie la photo, suit le 303',
  'répond 422 en gardant le texte saisi',
  'refuse un nom trop court',
  'hydrate une réponse 422',
];

export default defineConfig({
  ...nxE2EPreset(fileURLToPath(import.meta.url), { testDir: './e2e' }),
  workers: 1,
  use: { baseURL, trace: 'on-first-retry' },
  webServer: process.env['BASE_URL']
    ? undefined
    : {
        command: `npx vite --config apps/demo-ssr/vite.config.ts --port ${port} --strictPort`,
        // The canonical links the server writes start where it is reached.
        env: {
          PUBLIC_ORIGIN: baseURL,
          // This command starts Vite alone, without the type-check watcher.
          DEMO_SSR_TYPECHECK: 'off',
          // A value for this local test server only.
          FORM_SECRET: 'demo-ssr-e2e-only-secret-never-used-elsewhere',
        },
        url: baseURL,
        reuseExistingServer: false,
        cwd: workspaceRoot,
      },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      grepInvert: new RegExp(NEEDS_HOST_COOKIE.join('|')),
    },
  ],
});
