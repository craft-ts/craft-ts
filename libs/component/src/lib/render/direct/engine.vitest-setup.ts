/**
 * Setup file of `vitest.direct.config.ts`: runs the component specs on the
 * second engine. It is excluded from the published build (`tsconfig.lib.json`).
 *
 * `CRAFT_DIRECT_PROOF=throw` makes every mount through the second engine throw:
 * the suite must then fail, which shows the switch is plugged in. Run that proof
 * with `node tools/run-lib-vitest.mjs`, never with `nx run …:test-direct`: the
 * variable is not an input of the target, so Nx may replay a cached success.
 */

import { observeDirectMounts } from './direct-mount-node';
import { installDirectEngine } from './install';

installDirectEngine();

if (process.env['CRAFT_DIRECT_PROOF'] === 'throw') {
  observeDirectMounts(() => {
    throw new Error('CRAFT_DIRECT_PROOF: directMountNode was reached.');
  });
}
