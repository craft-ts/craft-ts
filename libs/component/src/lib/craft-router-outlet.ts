import {
  craftExpose,
  craftRouteTarget,
  craftService,
  craftUse,
  createCraftRouterOutletController,
  withProviders,
  type EmptyComponentDependencies,
} from '@craft-ts/core';
import { craftComponent } from './component';
import { DefaultCraftPendingComponent } from './craft-default-pending';
import { ɵinjectCraftRouteLoadErrorComponent } from './craft-host-tokens';
import type { CraftComponent } from './types';
import type { ComponentNode } from './render/vnode';

/**
 * Functional non-blocking router outlet.
 *
 * The routing state machine lives in `@craft-ts/core`; this component owns its
 * render lifetime and mounts the active route target with the
 * route-scoped injector supplied by the controller.
 */
type CraftRouterOutletTemplate = () => unknown;

/**
 * The outlet controller is the route's render lifetime: one per mounted outlet,
 * never one per render.
 */
const { CraftRouterOutletState, provideCraftRouterOutletState } = craftService(
  { name: 'craftRouterOutletState', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose(
      'outlet',
      createCraftRouterOutletController({
        defaultPendingComponent: craftRouteTarget(DefaultCraftPendingComponent),
        routeLoadErrorComponent: () => {
          const component = ɵinjectCraftRouteLoadErrorComponent();
          return component ? craftRouteTarget(component) : null;
        },
      }),
    );
  },
);

export const CraftRouterOutlet = craftComponent(
  'CraftRouterOutlet',
  function* () {
    const { outlet } = yield* CraftRouterOutletState();
    const target = craftUse(outlet.displayedTarget());
    if (!target) return [];
    const node = (target.component as CraftComponent<any>)(
      craftUse(outlet.displayedProps()) as never,
    ) as ComponentNode;
    return Object.assign(node, {
      injector: craftUse(outlet.displayedInjector()),
    });
  },
).pipe(
  withProviders(() => [provideCraftRouterOutletState()]),
) as CraftComponent<
  Record<never, never>,
  // The outlet depends on nothing itself; each route is checked on its own.
  EmptyComponentDependencies,
  CraftRouterOutletTemplate
>;
