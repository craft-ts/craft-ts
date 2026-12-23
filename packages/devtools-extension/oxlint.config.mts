import { defineConfig } from 'oxlint';
import baseConfig, { ignorePatterns } from '../../oxlint.config.mts';

export default defineConfig({
  extends: [baseConfig],
  ignorePatterns: [...ignorePatterns, '**/scripts/**'],
});
