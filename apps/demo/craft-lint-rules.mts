import craftRules from '../../libs/dev-tools/src/eslint-rules/oxlint.cjs';

export const craftDemoRules = {
  ...craftRules.configs.recommended.rules,
  // The demo is where the declarative patterns are taught, so it holds them.
  ...craftRules.configs.declarative.rules,
};
