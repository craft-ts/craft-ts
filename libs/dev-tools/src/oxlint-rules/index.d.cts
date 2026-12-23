import type { ExternalPluginEntry, OxlintConfig } from 'oxlint';

/** The presets `index.cjs` assigns to `plugin.configs`. */
type CraftConfigName =
  | 'e2e'
  | 'recommended'
  | 'plainFrontend'
  | 'a11y'
  | 'declarative'
  | 'security'
  | 'style'
  | 'i18n'
  | 'typedCss';

/** A preset names the plugin too: `extends: [preset]` needs nothing else. */
interface CraftPreset {
  readonly jsPlugins: ExternalPluginEntry[];
  readonly rules: NonNullable<OxlintConfig['rules']>;
}

declare const plugin: {
  readonly meta: { readonly name: 'craft-ts' };
  readonly rules: Readonly<Record<string, unknown>>;
  readonly configs: Readonly<Record<CraftConfigName, CraftPreset>>;
};

export = plugin;
