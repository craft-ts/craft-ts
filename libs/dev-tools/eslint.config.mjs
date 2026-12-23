import baseConfig from '../../eslint.config.mjs';
import noDomGlobals from './src/eslint-rules/no-dom-globals-config.cjs';

export default [
  ...baseConfig,
  {
    ignores: ['**/tests/architecture/fixtures/**'],
  },
  {
    files: ['**/*.json'],
    rules: {
      '@nx/dependency-checks': [
        'error',
        {
          // The rule does not read `npm:` aliases (`npm:typescript@7.1.2`).
          ignoredDependencies: ['tslib', '@typescript/native'],
          ignoredFiles: [
            '{projectRoot}/eslint.config.{js,cjs,mjs,ts,cts,mts}',
            '{projectRoot}/vite.config.{js,ts,mjs,mts}',
          ],
        },
      ],
    },
    languageOptions: {
      parser: await import('jsonc-eslint-parser'),
    },
  },
  noDomGlobals,
];
