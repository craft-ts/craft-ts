// The part of `crossTab` every reaction carries: keep it small. The channel is
// in `cross-tab-reload.ts`, which has no runtime import on purpose: sharing a
// module with it would make a bundler split the initial chunk for everyone.
import { ɵinjectCraftPlatform } from './craft-platform';
import { isCraftReplaying } from './craft-replay';
import type { CrossTabLink, CrossTabScope } from './cross-tab-reload';
import {
  CraftToken,
  DestroyRef,
  inject,
  type Provider,
} from './host/craft-compat';

const CRAFT_CROSS_TAB_CHANNEL_NAME = new CraftToken<string>(
  'CRAFT_CROSS_TAB_CHANNEL_NAME',
);

/** Resolved at the root: one scope, hence one channel, per application. */
const CRAFT_CROSS_TAB_SCOPE = new CraftToken<CrossTabScope>(
  'CRAFT_CROSS_TAB_SCOPE',
  {
    providedIn: 'root',
    factory: () => ({
      platform: ɵinjectCraftPlatform(),
      channelName: inject(CRAFT_CROSS_TAB_CHANNEL_NAME, { optional: true }),
      destroyRef: inject(DestroyRef),
      isReplaying: isCraftReplaying,
    }),
  },
);

/**
 * Names the `BroadcastChannel` behind `crossTab: true`. By default the name
 * carries the `<base href>` of the application, so two applications served
 * under different base paths of one origin do not hear each other. Set it when
 * they share a base path.
 *
 * ```ts
 * craftAppConfig({}).pipe(
 *   withProviders(() => [provideCraftCrossTabChannel('shop-back-office')]),
 * );
 * ```
 */
export function provideCraftCrossTabChannel(name: string): Provider {
  return { provide: CRAFT_CROSS_TAB_CHANNEL_NAME, useValue: name };
}

/**
 * Fetches the channel for a reaction that asks for it. Must run in the injection
 * context of the query. On the server there is nothing to fetch.
 */
export function ɵjoinCrossTab(
  mutation: string,
  reload: () => void,
  destroyRef: DestroyRef,
): Promise<CrossTabLink | undefined> | undefined {
  const scope = inject(CRAFT_CROSS_TAB_SCOPE);
  if (scope.platform?.kind === 'server') return undefined;
  return import('./cross-tab-reload').then(
    ({ ɵjoinCrossTabReload }) =>
      ɵjoinCrossTabReload(scope, mutation, reload, destroyRef),
    // A chunk that cannot be fetched leaves the tab as without `crossTab`.
    () => undefined,
  );
}
