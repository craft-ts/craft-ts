import publishedConfig from '../../eslint.published.config.mjs';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';
import craftRules from '../dev-tools/src/eslint-rules/index.cjs';

export default [
  // The review app is its own Nx project (craft-ts-style-attestation-app),
  // linted by its own target with its own config.
  { ignores: ['**/attestation-app/**'] },
  ...publishedConfig,
  noDomGlobals,
  {
    // The review e2e find elements by role, label or text. They record no Craft
    // session of their own, so the session contract does not apply.
    files: ['**/e2e/**/*.spec.ts'],
    plugins: { 'craft-ts': craftRules },
    rules: { 'craft-ts/e2e-user-facing-locators': 'error' },
  },
];
