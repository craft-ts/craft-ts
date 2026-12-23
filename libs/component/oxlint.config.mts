import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';
import craftRules from '../dev-tools/src/eslint-rules/oxlint.cjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        'craft-ts/require-direct-craft-component-template': 'error',
        'craft-ts/require-craft-service-input-scope': 'error',
      },
    },
    {
      // Les libs implémentent les garde-fous : elles s'y soumettent aussi, à
      // l'exception documentée près.
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
      rules: {
        ...craftRules.configs.security.rules,
      },
    },
    {
      files: ['**/*.ts'],
      rules: {
        '@typescript-eslint/no-unused-vars': [
          'warn',
          {
            argsIgnorePattern: '^_',
            varsIgnorePattern: '^_',
          },
        ],
        '@typescript-eslint/no-explicit-any': 'off',
        '@typescript-eslint/no-empty-object-type': 'off',
        '@typescript-eslint/no-unsafe-function-type': 'off',
      },
    },
    {
      files: ['**/*.spec.ts'],
      rules: {
        'no-constant-condition': 'off',
      },
    },
    noDomGlobals,
  ],
});
