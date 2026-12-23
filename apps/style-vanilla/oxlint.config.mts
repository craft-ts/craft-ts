import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';

export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      // Build tooling loads the workspace plugin from source, as the other apps'
      // Vite configs do.
      files: ['**/vite.config.ts', '**/vitest.config.ts'],
      rules: {
        '@nx/enforce-module-boundaries': 'off',
      },
    },
  ],
});
