import baseConfig from '../../eslint.config.mjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default [
  ...baseConfig,
  {
    files: ['**/*.json'],
    rules: {
      '@nx/dependency-checks': [
        'error',
        {
          ignoredDependencies: ['tslib'],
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
  noDomGlobals,
];
