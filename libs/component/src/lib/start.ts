import type { CheckedAppConfig } from '@craft-ts/core';
import {
  bootstrapCraft,
  type CraftBootConfig,
  type CraftAppRef,
} from './bootstrap';
import {
  hydrateCraft,
  type HydrateCraftOptions,
  type HydratedCraftAppRef,
} from './hydrate';

/** Options shared by a normal browser start and an SSR hydration. */
export type StartCraftOptions<
  Config = CraftBootConfig,
  Props extends object = object,
> = HydrateCraftOptions<Config, Props>;

export type StartedCraftAppRef = CraftAppRef | HydratedCraftAppRef;

/**
 * Starts a Craft application in the browser.
 *
 * If the host contains Craft's SSR hydration marker, the existing DOM is
 * hydrated; otherwise a fresh client render is mounted. In both cases a promise
 * or a stream returned by a start function delays it: see `CraftAppRef.ready`.
 */
export function startCraft<
  const Config extends CraftBootConfig,
  Props extends object = {},
>(
  options: StartCraftOptions<
    CheckedAppConfig<Config, Extract<keyof Props, string>>,
    Props
  >,
): StartedCraftAppRef {
  const host =
    options.host ?? document.querySelector('craft-root') ?? document.body;

  if (host.hasAttribute('data-craft-hk')) {
    return hydrateCraft<Config, Props>({ ...options, host });
  }

  return bootstrapCraft<Config>({
    config: options.config as unknown as CheckedAppConfig<Config>,
    host,
    mode: options.mode,
  });
}
