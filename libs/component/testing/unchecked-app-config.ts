import type { CraftUncheckedAppConfig } from '@craft-ts/core';
import type { CraftBootConfig } from '../src/lib/bootstrap';

/**
 * For tests only: lets `bootstrapCraft`, `hydrateCraft`, `renderCraft` and
 * `startCraft` accept a config without checking its services. Use it when a
 * test starts an app that is incomplete on purpose, or whose config has lost
 * its type. A real application never uses it: a missing service would then
 * only fail at runtime.
 *
 * The config is returned as it is, with the rest of its type. A later
 * `.pipe(...)` makes a new config, which is checked again: apply it last.
 */
export function uncheckedAppConfig<const Config extends CraftBootConfig>(
  config: Config,
): Config & CraftUncheckedAppConfig {
  return config as Config & CraftUncheckedAppConfig;
}
