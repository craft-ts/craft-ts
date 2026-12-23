import { defineConfig } from 'oxlint';
import baseConfig, { ignorePatterns } from '../../oxlint.config.mts';
import craftRules from '../../libs/dev-tools/src/eslint-rules/oxlint.cjs';

export default defineConfig({
  extends: [baseConfig],
  ignorePatterns: [...ignorePatterns, '**/architecture/catalog.ts'],
  overrides: [
    {
      // The dashboard is styled with the design system and nothing else: the
      // `style` preset (no raw class, no inline style, no raw CSS value, the
      // boundary of a `*.style.ts`), then `a11y` and `typedCss`. They apply to
      // every file authored under `src`, the sheet included.
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        ...craftRules.configs.security.rules,
        ...craftRules.configs.style.rules,
        ...craftRules.configs.a11y.rules,
        ...craftRules.configs.typedCss.rules,
        ...craftRules.configs.i18n.rules,
      },
    },
    {
      // The rest of `recommended` describes authored Craft code, not a sheet:
      // `as const` on an axis is how the sheets of `libs/ui` are written too.
      files: ['**/src/**/*.ts'],
      excludeFiles: [
        '**/src/**/*.spec.ts',
        '**/src/**/*.test.ts',
        '**/*.style.ts',
      ],
      rules: { ...craftRules.configs.recommended.rules },
    },
    {
      // The dashboard's e2e find what a reader sees by role, label or text, and
      // the replay's own machinery by the part the sheet names. They record no
      // Craft session of their own, so the session contract does not apply.
      files: ['**/e2e/**/*.spec.ts'],
      rules: { 'craft-ts/e2e-user-facing-locators': 'error' },
    },
    {
      files: ['**/vite.config.ts', '**/vitest.config.ts'],
      rules: {
        '@nx/enforce-module-boundaries': 'off',
      },
    },
  ],
});
