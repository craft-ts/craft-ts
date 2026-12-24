import { defineConfig } from 'oxlint';
import publishedConfig from '../../oxlint.published.config.mts';
import noDomGlobals from '../dev-tools/src/oxlint-rules/no-dom-globals-config.cjs';

export default defineConfig({
  extends: [publishedConfig],
  overrides: [
    {
      // Relative imports that are the point of the file: the compiled suite reads the Vite config
      // of the renderer before any alias exists, and the spec compares with its test renderer,
      // which the source aliases do not expose.
      files: ['**/vitest.compiled.config.ts', '**/compile-tags.spec.ts'],
      rules: { '@nx/enforce-module-boundaries': 'off' },
    },
    noDomGlobals,
  ],
});
