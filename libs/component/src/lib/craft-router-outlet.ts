import {
  craftExpose,
  craftRouteTarget,
  craftService,
  craftUse,
  createCraftRouterOutletController,
  isCraftException,
  isCraftGenShortCircuit,
  isCraftNotSettled,
  withProviders,
  type CraftRouter,
  type EmptyComponentDependencies,
} from '@craft-ts/core';
import {
  ɵcraftNextPage,
  ɵcraftRunAgainIfReached,
} from '@craft-ts/core/internal';
import { CraftUnhandledExceptionError } from './catch-node';
import { craftComponent } from './component';
import { DefaultCraftPendingComponent } from './craft-default-pending';
import { ɵinjectCraftRouteLoadErrorComponent } from './craft-host-tokens';
import { HydrationMismatchError } from './render/hydration';
import type { CraftComponent } from './types';
import { ɵunmountNotices, type ComponentNode } from './render/vnode';

/**
 * Functional non-blocking router outlet.
 *
 * The routing state machine lives in `@craft-ts/core`; this component owns its
 * render lifetime and mounts the active route target with the
 * route-scoped injector supplied by the controller.
 */
type CraftRouterOutletTemplate = () => unknown;

/**
 * The outlet shows the current match of the router: an application whose
 * providers no longer prove one is refused. The routes themselves are checked
 * on their own.
 */
type CraftRouterOutletDependencies = Omit<
  EmptyComponentDependencies,
  'missingProvider'
> & { missingProvider: { CraftRouter: CraftRouter } };

/**
 * A failure nothing else answers for: not a typed exception, not a value still
 * settling, not server HTML that does not match.
 */
function isUnexpected(error: unknown): boolean {
  return !(
    isCraftException(error) ||
    isCraftGenShortCircuit(error) ||
    isCraftNotSettled(error) ||
    error instanceof CraftUnhandledExceptionError ||
    error instanceof HydrationMismatchError
  );
}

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
    // The page is drawn by this effect, and may navigate from there.
    ɵcraftRunAgainIfReached();
    ɵcraftNextPage();
    const target = craftUse(outlet.displayedTarget());
    if (!target) return [];
    const node = (target.component as CraftComponent<any>)(
      craftUse(outlet.displayedProps()) as never,
    ) as ComponentNode;
    ɵunmountNotices.set(node, () => outlet.ɵonDisplay('unmounting'));
    return Object.assign(node, {
      injector: craftUse(outlet.displayedInjector()),
      ɵroutedInputs: true,
      ɵonMountError: (error: unknown) => {
        if (isUnexpected(error)) outlet.ɵonDisplay('mount-failed');
      },
    });
  },
).pipe(
  withProviders(() => [provideCraftRouterOutletState()]),
) as unknown as CraftComponent<
  Record<never, never>,
  CraftRouterOutletDependencies,
  CraftRouterOutletTemplate
>;
