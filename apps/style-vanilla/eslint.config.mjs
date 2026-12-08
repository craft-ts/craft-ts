import baseConfig from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    // Build tooling loads the workspace plugin from source, as the other apps'
    // Vite configs do.
    files: ['**/vite.config.ts', '**/vitest.config.ts'],
    rules: {
      '@nx/enforce-module-boundaries': 'off',
    },
  },
];
