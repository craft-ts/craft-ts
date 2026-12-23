/**
 * The Craft rules as an Oxlint plugin: the rules of `index.cjs`, those that read
 * types being given them by `oxlint-types.cjs`.
 */
const plugin = require('./index.cjs');
const { withTypes } = require('./oxlint-types.cjs');

/** The rules that read `parserServices`, directly or through a helper. */
const TYPED_RULES = [
  'no-craft-computed-side-effects',
  'no-i18n-composition',
  'no-imperative-template-action-chain',
  'no-reserved-component-input-name',
  'prefer-computed-local-dependency',
  'prefer-craft-computed-for-reactive-array-length',
  'prefer-craft-computed-for-reactive-generator',
  'prefer-insert-entity-cache',
  'prefer-route-param-codec',
  'require-craft-method-for-yieldable-callback',
  'require-craft-service-input-scope',
  'require-fixed-component-provider-list',
  'require-reactive-template-bindings',
  'require-settled-template-read',
  'require-yieldable-reactive-read',
  'require-yieldable-template-method',
  'style-file-boundary',
];

module.exports = {
  ...plugin,
  meta: { ...plugin.meta, name: 'craft-ts' },
  rules: {
    ...plugin.rules,
    ...Object.fromEntries(
      TYPED_RULES.map((name) => [name, withTypes(plugin.rules[name])]),
    ),
  },
  TYPED_RULES,
};
