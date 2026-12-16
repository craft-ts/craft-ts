import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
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
];
