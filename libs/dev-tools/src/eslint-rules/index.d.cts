import type { ESLint } from 'eslint';

/** The presets `index.cjs` assigns to `plugin.configs`. */
type CraftConfigName =
  | 'e2e'
  | 'recommended'
  | 'effect'
  | 'plainFrontend'
  | 'a11y'
  | 'declarative'
  | 'security'
  | 'style'
  | 'i18n'
  | 'typedCss';

declare const plugin: ESLint.Plugin & {
  readonly configs: Readonly<Record<CraftConfigName, Linter.Config>>;
};

export = plugin;
