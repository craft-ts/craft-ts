import { ɵcraftValueService } from './craft-service';
import { runCraftRouteChainAsync } from './craft-guard-runtime';

const craftRouteChainRunnerService = ɵcraftValueService(
  { name: 'CraftRouteChainRunner', providedIn: 'global' },
  () => runCraftRouteChainAsync,
) as unknown as {
  CraftRouteChainRunner: () => Generator<
    unknown,
    typeof runCraftRouteChainAsync,
    unknown
  >;
  CRAFT_ROUTE_CHAIN_RUNNER_META_DATA: {
    inject(): typeof runCraftRouteChainAsync;
  };
};
export const CraftRouteChainRunner =
  craftRouteChainRunnerService.CraftRouteChainRunner;
export const ɵinjectCraftRouteChainRunner =
  (): typeof runCraftRouteChainAsync =>
    craftRouteChainRunnerService.CRAFT_ROUTE_CHAIN_RUNNER_META_DATA.inject();
