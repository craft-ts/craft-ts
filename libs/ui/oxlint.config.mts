import { defineConfig } from 'oxlint';
import publishedConfig from '../../oxlint.published.config.mts';
import craftRules from '../dev-tools/src/eslint-rules/oxlint.cjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

/**
 * The preset every published package runs, plus the three that police the
 * design system: the components are written with it and nothing else, so
 * `style` (no raw CSS value, class, inline style, `:has()`, and the boundary of
 * a `*.style.ts`), `a11y` (a control has a name and a type, an image an `alt`)
 * and `typedCss` (hover is an axis, text colour is modelled) apply to
 * everything authored under `src`.
 *
 * Specs are an executable boundary of their own.
 */
export default defineConfig({
  extends: [publishedConfig],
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
    noDomGlobals,
  ],
});
