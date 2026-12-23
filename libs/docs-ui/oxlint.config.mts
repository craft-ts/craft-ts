import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';
import craftRules from '../dev-tools/src/eslint-rules/oxlint.cjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

/**
 * The docs components are written with the design system and nothing else, so
 * the three presets that police that apply to everything authored under `src`:
 * `style` (no raw CSS value, class, inline style, `:has()`, and the boundary of
 * a `*.style.ts`), `a11y` (a control has a name and a type, an image an `alt`)
 * and `typedCss` (hover is an axis, text colour is modelled).
 *
 * Specs and the preview harness are executable boundaries of their own.
 */
export default defineConfig({
  extends: [baseConfig],
  overrides: [
    {
      files: ['**/src/**/*.ts'],
      excludeFiles: ['**/*.spec.ts'],
      rules: {
        ...craftRules.configs.style.rules,
        ...craftRules.configs.a11y.rules,
        ...craftRules.configs.typedCss.rules,
      },
    },
    {
      // A relative import that is the point of the file: the preview harness loads the style
      // plugin by path (a Vite config is read before any alias exists).
      files: ['**/vite.preview.config.ts'],
      rules: { '@nx/enforce-module-boundaries': 'off' },
    },
    noDomGlobals,
  ],
});
