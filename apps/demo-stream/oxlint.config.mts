import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';
import craftRules from '../../libs/dev-tools/src/eslint-rules/oxlint.cjs';

export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        ...craftRules.configs.security.rules,
        ...craftRules.configs.recommended.rules,
      },
    },
    {
      files: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        '@typescript-eslint/no-non-null-assertion': 'off',
      },
    },
    {
      files: ['**/vite.config.ts', '**/vitest.config.ts'],
      rules: {
        '@nx/enforce-module-boundaries': 'off',
      },
    },
  ],
});
