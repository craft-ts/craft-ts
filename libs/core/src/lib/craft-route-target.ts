import { runInCraftContext, type CraftInjector } from './host/craft-compat';
import { type CraftServiceProvider, ɵcraftValueService } from './craft-service';

/**
 * What a route mounts. The renderer package owns the concrete component type.
 */
export type CraftRouteTarget<Component = unknown> = {
  readonly kind: 'craft';
  /** Opaque in core; `@craft-ts/component` owns the concrete renderer. */
  readonly component: Component;
};

/**
 * A route's component: the Craft component itself, or an explicit target.
 */
export type CraftRouteTargetInput = object | CraftRouteTarget;

/** Route-scoped target consumed by `CraftRouterOutletController`. */
const craftRouteTargetService = ɵcraftValueService(
  { name: 'CraftRouteTarget', providedIn: 'toProvide' },
  (inputs: {
    $provided?: CraftRouteTarget | null | (() => CraftRouteTarget | null);
  }) => {
    if (typeof inputs.$provided === 'function') {
      return inputs.$provided();
    }
    return inputs.$provided ?? null;
  },
) as unknown as {
  CraftRouteTarget: () => Generator<never, CraftRouteTarget | null, unknown>;
  provideCraftRouteTarget: (
    value: CraftRouteTarget | null | (() => CraftRouteTarget | null),
  ) => CraftServiceProvider;
  CRAFT_ROUTE_TARGET_META_DATA: { inject(): CraftRouteTarget | null };
};

export const CraftRouteTarget = craftRouteTargetService.CraftRouteTarget;
export const provideCraftRouteTarget = (
  value: CraftRouteTarget | null | (() => CraftRouteTarget | null),
): CraftServiceProvider =>
  craftRouteTargetService.provideCraftRouteTarget(value);

export function ɵinjectCraftRouteTarget(): CraftRouteTarget | null {
  try {
    return craftRouteTargetService.CRAFT_ROUTE_TARGET_META_DATA.inject();
  } catch {
    return null;
  }
}

export function ɵinjectCraftRouteTargetIn(
  injector: CraftInjector,
): CraftRouteTarget | null {
  return runInCraftContext(injector, () => ɵinjectCraftRouteTarget());
}

export function craftRouteTarget<Component>(
  component: Component,
): CraftRouteTarget<Component> {
  return { kind: 'craft', component };
}

export function isCraftRouteTarget(value: unknown): value is CraftRouteTarget {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    (value as { readonly kind?: unknown }).kind === 'craft' &&
    'component' in value
  );
}

/**
 * A bare component is a Craft component; callers can also use
 * `craftRouteTarget(...)` for an explicit target.
 */
export function normalizeCraftRouteTarget(
  input: CraftRouteTargetInput,
): CraftRouteTarget {
  return isCraftRouteTarget(input) ? input : craftRouteTarget(input);
}
