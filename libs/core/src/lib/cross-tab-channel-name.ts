import { CraftToken, type Provider } from './host/craft-compat';

// Kept apart from `cross-tab-reload.ts`: an application that names its channel
// must not pull the channel itself into its initial bundle.
export const CRAFT_CROSS_TAB_CHANNEL_NAME = new CraftToken<string>(
  'CRAFT_CROSS_TAB_CHANNEL_NAME',
);

/**
 * Names the `BroadcastChannel` behind `crossTab: true`. By default the name
 * carries the `<base href>` of the application, so two applications served
 * under different base paths of one origin do not hear each other. Set it when
 * they share a base path.
 *
 * ```ts
 * craftAppConfig().pipe(
 *   withProviders(() => [provideCraftCrossTabChannel('shop-back-office')]),
 * );
 * ```
 */
export function provideCraftCrossTabChannel(name: string): Provider {
  return { provide: CRAFT_CROSS_TAB_CHANNEL_NAME, useValue: name };
}
