import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';
import craftRules from '../dev-tools/src/oxlint-rules/index.cjs';
import noDomGlobals from '../dev-tools/src/oxlint-rules/no-dom-globals-config.cjs';

export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      // Les libs implémentent les garde-fous : elles s'y soumettent aussi, à
      // l'exception documentée près (exemptions `craft-security-ignore` et
      // `oxlint-disable` justifiés dans les fichiers concernés).
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        ...craftRules.configs.security.rules,
        'craft-ts/require-craft-service-input-scope': 'error',
        // In no preset: it only guards these sources.
        'craft-ts/no-authored-craft-token': 'error',
      },
    },
    {
      files: ['**/*.ts'],
      rules: {
        'craft-ts/no-invalid-insertion-pipe': 'error',
        'craft-ts/no-redundant-primitive-insertion': 'error',
        '@typescript-eslint/no-unused-vars': [
          'warn',
          {
            argsIgnorePattern: '^_',
            varsIgnorePattern: '^_',
          },
        ],
        'no-empty-object-type': 'off',
        '@typescript-eslint/no-empty-object-type': 'off',
        '@typescript-eslint/no-unsafe-function-type': 'off',
        '@typescript-eslint/no-empty-interface': 'off',
        '@typescript-eslint/no-namespace': 'off',
      },
    },
    {
      files: ['**/*.spec.ts'],
      rules: {
        '@nx/enforce-module-boundaries': 'off',
        'no-constant-condition': 'off',
        'no-empty': 'off',
        '@typescript-eslint/ban-ts-comment': 'off',
        '@typescript-eslint/no-empty-function': 'off',
        '@typescript-eslint/no-inferrable-types': 'off',
        '@typescript-eslint/no-unused-expressions': 'off',
      },
    },
    {
      // Public-surface type tests import `@craft-ts/core` by its published name
      // on purpose (see tsconfig.public-surface.json): a relative path would
      // test the sources instead of what a consumer can reach.
      files: ['**/type-tests/**/*.ts'],
      rules: { '@nx/enforce-module-boundaries': 'off' },
    },
    noDomGlobals,
  ],
});
