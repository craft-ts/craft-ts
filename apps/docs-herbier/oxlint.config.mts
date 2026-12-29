import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';
import craftRules from '../../libs/dev-tools/src/oxlint-rules/index.cjs';

export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      // The pieces of the docs that are the site's own — the author's note, the agent
      // prompt, the template migrator — are written with the design system only, like
      // the theme they stand on.
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/*.spec.ts'],
      rules: {
        ...craftRules.configs.style.rules,
        ...craftRules.configs.a11y.rules,
        ...craftRules.configs.typedCss.rules,
        // A function that frames content must not forget what the content needs.
        'craft-ts/require-craft-component-for-exported-node-factory': 'error',
        // A site sheet reads the theme from the docs theme's style entry: still
        // vocabulary only, which is what the rule protects.
        'craft-ts/style-file-boundary': [
          'error',
          { allow: ['@craft-ts/docs-ui/style'] },
        ],
      },
    },
    {
      // The Vite configs and the preview server load tooling by relative path (a config is
      // read before any alias exists).
      files: ['**/*.config.ts', '**/preview.mjs'],
      rules: { '@nx/enforce-module-boundaries': 'off' },
    },
  ],
});
