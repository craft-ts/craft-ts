import baseConfig from '../../eslint.config.mjs';
import craftRules from '../dev-tools/src/eslint-rules/index.cjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default [
  ...baseConfig,
  {
    files: ['**/src/**/*.ts'],
    ignores: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
    plugins: {
      'craft-ts': craftRules,
    },
    rules: {
      'craft-ts/require-direct-craft-component-template': 'error',
      'craft-ts/require-craft-service-input-scope': 'error',
    },
  },
  {
    // Les libs implémentent les garde-fous : elles s'y soumettent aussi, à
    // l'exception documentée près.
    files: ['**/src/**/*.ts'],
    ignores: ['**/src/**/*.spec.ts', '**/src/**/*.test.ts'],
    plugins: {
      'craft-ts': craftRules,
    },
    rules: {
      ...craftRules.configs.security.rules,
    },
  },
  {
    files: ['**/*.json'],
    rules: {
      '@nx/dependency-checks': [
        'error',
        {
          ignoredDependencies: ['tslib', 'vitest'],
          ignoredFiles: [
            '{projectRoot}/{eslint,oxlint}.config.{js,cjs,mjs,ts,cts,mts}',
          ],
        },
      ],
    },
    languageOptions: {
      parser: await import('jsonc-eslint-parser'),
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
];
