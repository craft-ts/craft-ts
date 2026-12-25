import { describe, expect, it } from 'vitest';
import { CRAFT_DEPLOYMENT_DIAGNOSTICS } from './diagnostics';

describe('deployment diagnostics', () => {
  it('names every manifest file the CLI looks for', () => {
    const { cause } =
      CRAFT_DEPLOYMENT_DIAGNOSTICS.CRAFT_DEPLOY_CONFIG_NOT_FOUND;

    for (const extension of ['ts', 'mts', 'mjs', 'js', 'json']) {
      expect(cause).toContain(`\`craft.deploy.${extension}\``);
    }
  });
});
