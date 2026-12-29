import {
  craftRouteTarget,
  provideCraftRouteTarget,
  type ComponentDepsCarrier,
  type ComponentDepsOf,
  type ComponentExceptionsCarrier,
  type CraftNeedsCarrier,
  type CraftRootNeed,
  type CraftScreenNeed,
  type CraftRouteLazyLoadHelpers,
  type CraftHost,
  type CraftHostNodeOf,
  type CraftHostVocabularyOf,
  type CraftInjector,
  type Provider,
  type ValueProvider,
  provideCraftHost,
} from '@craft-ts/core';
import { ɵcreateCraftChildInjector as createCraftChildInjector } from '@craft-ts/core/internal';
import {
  provideCraftGlobalErrorComponent as provideGlobalErrorComponentService,
  provideCraftPendingComponent as providePendingComponentService,
  provideCraftRootComponent as provideRootComponentService,
  provideCraftRouteLoadErrorComponent as provideRouteLoadErrorComponentService,
  provideCraftRoutedComponent as provideRoutedComponentService,
} from './craft-host-tokens';
import {
  mountInterpretedComponent,
  type MountedCraftComponent,
} from './render/interpreter';
import type { HostShowsComponent } from './template-contract';
import type {
  ComponentFieldExceptionsOf,
  ComponentInitializationExceptionsOf,
  ComponentNameOf,
  CraftComponent,
  PropsOf,
} from './types';

export type CraftMountRef<Props extends object> = MountedCraftComponent<Props>;

type IsAny<Value> = 0 extends 1 & Value ? true : false;

type RequireHandledMountFieldExceptions<Component> =
  IsAny<ComponentFieldExceptionsOf<Component>> extends true
    ? unknown
    : unknown extends ComponentFieldExceptionsOf<Component>
      ? unknown
      : [ComponentFieldExceptionsOf<Component>] extends [never]
        ? unknown
        : {
            'fieldErrorNode.exhaustive is required before mounting component field exceptions': ComponentFieldExceptionsOf<Component>;
          };

export function mountCraftComponent<Component extends CraftComponent<any>>(
  component: Component & RequireHandledMountFieldExceptions<Component>,
  hostElement: Element,
  injector: CraftInjector,
  props: PropsOf<Component> = {} as PropsOf<Component>,
): CraftMountRef<PropsOf<Component>> {
  return mountInterpretedComponent(component, hostElement, injector, props);
}

/**
 * Mounts `component` on `host` (a terminal, the test host, any target other
 * than the DOM), under `root`, one of the host's own nodes. Every component
 * below renders on the same host.
 *
 * When the host types the tags it shows (`elements`), a component whose
 * template renders another tag, in a child component included, does not
 * compile. The host still refuses one the check cannot see
 * (`CraftHostElementError`).
 *
 * @experimental Mounting on a custom host is an experiment: its behaviour
 * (cleanup, capabilities, input) may still change in a minor release.
 */
export function mountCraftComponentOnHost<
  Component extends CraftComponent<any>,
  Host extends CraftHost<any>,
>(
  component: Component &
    RequireHandledMountFieldExceptions<Component> &
    HostShowsComponent<Component, CraftHostVocabularyOf<Host>>,
  host: Host,
  root: CraftHostNodeOf<Host>,
  injector: CraftInjector,
  props: PropsOf<Component> = {} as PropsOf<Component>,
): CraftMountRef<PropsOf<Component>> {
  const hostInjector = createCraftChildInjector(
    [provideCraftHost(host)],
    injector,
    'CraftHost',
  );
  // What the root held before: a mount that throws half way (a tag the host
  // refuses, an exception) takes back what it inserted.
  const before = new Set<object>();
  for (
    let child = host.firstChildOf(root);
    child !== null;
    child = host.nextOf(child)
  ) {
    before.add(child);
  }
  let mounted: CraftMountRef<PropsOf<Component>>;
  try {
    mounted = mountInterpretedComponent(
      component,
      root as unknown as Element,
      hostInjector,
      props,
    );
  } catch (error) {
    for (let child = host.firstChildOf(root); child !== null; ) {
      const next = host.nextOf(child);
      if (!before.has(child)) host.removeChild(root, child);
      child = next;
    }
    (hostInjector as { destroy?(): void }).destroy?.();
    throw error;
  }
  return {
    updateProps: (next) => mounted.updateProps(next),
    destroy() {
      mounted.destroy();
      (hostInjector as { destroy?(): void }).destroy?.();
    },
  };
}

type Route = {
  providers?: readonly unknown[];
};

export type Type<T> = new (...args: never[]) => T;

export function provideCraftComponent(
  component: CraftComponent<any>,
): Provider {
  return provideRoutedComponentService(component);
}

type RequireHandledRouteFieldExceptions<Component> =
  IsAny<ComponentFieldExceptionsOf<Component>> extends true
    ? unknown
    : unknown extends ComponentFieldExceptionsOf<Component>
      ? unknown
      : [ComponentFieldExceptionsOf<Component>] extends [never]
        ? unknown
        : {
            'fieldErrorNode.exhaustive is required before routing component field exceptions': ComponentFieldExceptionsOf<Component>;
          };

export function loadCraftComponent<const Component extends CraftComponent<any>>(
  loader: ((helpers: CraftRouteLazyLoadHelpers) => Promise<Component>) &
    RequireHandledRouteFieldExceptions<NoInfer<Component>>,
): {
  loadComponent: (helpers: CraftRouteLazyLoadHelpers) => Promise<Type<unknown>>;
  /** @internal The wiring of the route target; providers go through `.withProviders(...)`. */
  ɵrouteTargetProviders: NonNullable<Route['providers']>;
} & ComponentDepsCarrier<ComponentDepsOf<Component>> &
  ComponentExceptionsCarrier<ComponentInitializationExceptionsOf<Component>> {
  let loadedComponent: Component | undefined;

  const fragment = {
    loadComponent: async (helpers: CraftRouteLazyLoadHelpers) => {
      loadedComponent = (await loader(helpers)) as Component;
      // The outlet mounts Craft components directly from the route target.
      return loadedComponent as unknown as Type<unknown>;
    },
    ɵrouteTargetProviders: [
      provideCraftRouteTarget(() => {
        if (!loadedComponent) {
          throw new Error(
            'loadCraftComponent() must finish loading before its route target is resolved.',
          );
        }
        return craftRouteTarget(loadedComponent);
      }),
      {
        ...provideRoutedComponentService(() => {
          if (!loadedComponent) {
            throw new Error(
              'loadCraftComponent() must finish loading before the route host is created.',
            );
          }
          return loadedComponent;
        }),
      },
    ],
  };

  return fragment as unknown as {
    loadComponent: (
      helpers: CraftRouteLazyLoadHelpers,
    ) => Promise<Type<unknown>>;
    ɵrouteTargetProviders: NonNullable<Route['providers']>;
  } & ComponentDepsCarrier<ComponentDepsOf<Component>> &
    ComponentExceptionsCarrier<ComponentInitializationExceptionsOf<Component>>;
}

export function craftComponentRouteData(
  component: CraftComponent<any>,
): Readonly<Record<string, unknown>> {
  return { craftComponent: component };
}

export function provideCraftRootComponent<
  Component extends CraftComponent<any>,
>(
  component: Component,
): ValueProvider & CraftNeedsCarrier<CraftRootNeed<Component>> {
  return provideRootComponentService(component) as ValueProvider;
}

export function provideCraftGlobalErrorComponent<
  Component extends CraftComponent<any>,
>(
  component: Component,
): ValueProvider &
  CraftNeedsCarrier<
    CraftScreenNeed<Component, 'global error component', 'CraftGlobalError'>
  > {
  return provideGlobalErrorComponentService(component) as ValueProvider;
}

export function provideCraftRouteLoadErrorComponent<
  Component extends CraftComponent<any>,
>(
  component: Component,
): ValueProvider &
  CraftNeedsCarrier<
    CraftScreenNeed<
      Component,
      'route load error component',
      'CraftRouteLoadError' | 'CraftRouteLoadRecovery' | 'CraftGlobalError'
    >
  > {
  return provideRouteLoadErrorComponentService(component) as ValueProvider;
}

export function provideCraftPendingComponent<
  Component extends CraftComponent<any>,
>(
  component: Component,
): ValueProvider &
  CraftNeedsCarrier<
    CraftScreenNeed<Component, 'application pending component'>
  > {
  return providePendingComponentService(component) as ValueProvider;
}

export function craftPendingComponentRouteData(
  component: CraftComponent<any>,
): Readonly<Record<string, unknown>> {
  return { craftPendingComponent: component };
}
