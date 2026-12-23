import { defineConfig } from 'oxlint';
import baseConfig from './oxlint.config.mts';
import craftRules from './libs/dev-tools/src/eslint-rules/oxlint.cjs';

/**
 * The lint every published package runs: the workspace base plus Craft's
 * security rules on its runtime sources. Specs are left to the base config.
 *
 * A package that needs more (core, component) adds rules after this preset.
 */
export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      files: ['**/src/**/*.ts', '**/src/**/*.mts', '**/src/**/*.mjs'],
      excludeFiles: [
        // Build-time Vite plugins emit head tags from the project's own
        // configuration, never a template rendered with user data.
        '**/src/plugin/**',
        '**/*.spec.ts',
        '**/*.test.ts',
        '**/*.spec.mts',
        '**/*.test.mjs',
      ],
      rules: { ...craftRules.configs.security.rules },
    },
  ],
});
