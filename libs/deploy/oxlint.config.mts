import { defineConfig } from 'oxlint';
import publishedConfig from '../../oxlint.published.config.mts';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default defineConfig({
  extends: [publishedConfig],
  overrides: [noDomGlobals],
});
