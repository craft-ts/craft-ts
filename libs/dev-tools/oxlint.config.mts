import { defineConfig } from 'oxlint';
import baseConfig, { ignorePatterns } from '../../oxlint.config.mts';
import noDomGlobals from './src/eslint-rules/no-dom-globals-config.cjs';

export default defineConfig({
  extends: [baseConfig],
  ignorePatterns: [...ignorePatterns, '**/tests/architecture/fixtures/**'],
  overrides: [noDomGlobals],
});
