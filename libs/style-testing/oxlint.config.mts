import { defineConfig } from 'oxlint';
import { ignorePatterns } from '../../oxlint.config.mts';
import publishedConfig from '../../oxlint.published.config.mts';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default defineConfig({
  extends: [publishedConfig],
  ignorePatterns: [
    ...ignorePatterns,
    // The review app is its own Nx project (craft-ts-style-attestation-app),
    // linted by its own target with its own config.
    '**/attestation-app/**',
  ],
  overrides: [
    noDomGlobals,
    {
      // The review e2e find elements by role, label or text. They record no Craft
      // session of their own, so the session contract does not apply.
      files: ['**/e2e/**/*.spec.ts'],
      rules: { 'craft-ts/e2e-user-facing-locators': 'error' },
    },
  ],
});
