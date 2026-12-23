import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';

export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      // Une suite de conformité écrit volontairement du code « frontière » :
      // async/await, throw, accès DOM directs, assertions non-null.
      files: ['**/src/**/*.ts'],
      rules: {
        '@nx/enforce-module-boundaries': 'off',
        '@typescript-eslint/no-non-null-assertion': 'off',
      },
    },
    {
      files: ['**/vitest.config.ts'],
      rules: { '@nx/enforce-module-boundaries': 'off' },
    },
  ],
});
