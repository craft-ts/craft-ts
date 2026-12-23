import { defineConfig } from 'oxlint';
import baseConfig, { ignorePatterns } from '../../../oxlint.config.mts';
import craftRules from '../../dev-tools/src/eslint-rules/oxlint.cjs';

export default defineConfig({
  extends: [baseConfig],
  ignorePatterns: [...ignorePatterns, '**/architecture/catalog.ts'],
  overrides: [
    {
      files: ['**/src/**/*.ts'],
      rules: {
        ...craftRules.configs.security.rules,
      },
    },
    {
      files: ['**/src/**/*.ts'],
      // The app's specs drive it as the other apps' specs do (asynchronously,
      // through its real server); the Craft recommendations are for its code.
      excludeFiles: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        ...craftRules.configs.recommended.rules,
        'craft-ts/no-effect-import-in-frontend': 'error',
        // A size violation must fail lint: this application is validated through
        // the same gate as every other consumer of the Craft recommendations.
        'craft-ts/max-craft-component-lines': 'error',
      },
    },
    {
      // The review surface needs DOM operations that the deliberately narrow
      // BrowserDocument DSL does not expose. Keep that host access isolated.
      files: ['**/src/browser-adapter.ts'],
      rules: {
        'craft-ts/prefer-browser-boundaries': 'off',
      },
    },
    {
      // These supporting review projections intentionally prioritise a compact
      // inspector template over a deep-yieldable presentation adapter.
      files: [
        '**/src/application-overview.ts',
        '**/src/template-review-group.ts',
      ],
      rules: {
        'craft-ts/prefer-deep-yieldable-for-item': 'off',
      },
    },
    {
      // The filter count is derived from a query-parameter primitive. Its
      // insertion surface does not expose a derived-property slot, so keeping
      // the projection beside the filter service is the narrowest ownership.
      files: ['**/src/review-filters.service.ts'],
      rules: {
        'craft-ts/require-primitive-derived-property': 'off',
      },
    },
    {
      // The test harness starts the library's review server: that server is the
      // boundary the specs prove the app through.
      files: ['**/vitest.config.ts', '**/test/**/*.ts'],
      rules: { '@nx/enforce-module-boundaries': 'off' },
    },
    {
      // The review e2e find elements by role, label or text. They record no Craft
      // session of their own, so the session contract does not apply.
      files: ['**/e2e/**/*.spec.ts'],
      rules: { 'craft-ts/e2e-user-facing-locators': 'error' },
    },
  ],
});
