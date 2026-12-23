import { defineConfig } from 'oxlint';
import baseConfig from '../../oxlint.config.mts';
import noDomGlobals from '../dev-tools/src/eslint-rules/no-dom-globals-config.cjs';

export default defineConfig({
  extends: [baseConfig],
  overrides: [noDomGlobals],
});
