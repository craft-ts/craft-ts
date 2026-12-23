import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';
import { craftDemoRules } from '../demo/craft-lint-rules.mts';

export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      files: ['**/tests/snippets/**/*.spec.ts'],
      rules: {
        ...craftDemoRules,
        // Vitest callbacks are async; documented regions stay synchronous.
        'craft-ts/no-async-await': 'off',
        'craft-ts/prefer-browser-boundaries': 'off',
        '@typescript-eslint/no-non-null-assertion': 'off',
        // Documented examples declare APIs that the smoke test does not call.
        '@typescript-eslint/no-unused-vars': 'off',
        '@typescript-eslint/no-empty-function': 'off',
      },
    },
    {
      // Snippets are executable documentation and intentionally preserve
      // imperative examples that production Craft modules reject.
      files: ['**/tests/snippets/**/*.ts'],
      rules: {
        'craft-ts/prefer-craft-template-blocks': 'off',
        'craft-ts/no-direct-temporal-globals': 'off',
        'craft-ts/require-assert-exhaustive-route-exceptions': 'off',
        'craft-ts/no-type-assertions-in-craft-code': 'off',
        'craft-ts/app-start-registry-match': 'off',
        'craft-ts/no-craft-service-component-same-file': 'off',
        'craft-ts/craft-component-name-match': 'off',
        '@typescript-eslint/no-empty-function': 'off',
        '@typescript-eslint/no-unused-vars': 'off',
      },
    },
  ],
});
