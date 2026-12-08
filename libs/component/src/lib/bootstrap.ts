import {
  provideComponentRegister,
  provideCraftPlatform,
  provideCraftRuntimeMode,
  createBrowserPlatform,
  createComponentRegister,
  createCraftInjector,
  runInCraftContext,
  type CraftHost,
  type CraftHostNodeOf,
  type CraftHostVocabularyOf,
  type CraftInjector,
  type CraftRuntimeMode,
} from '@craft-ts/core';
import {
  ɵcreateCraftCleanup,
  ɵcreateCraftChildInjector as createCraftChildInjector,
  ɵgetCraftRootDefaultProviders as getCraftRootDefaultProviders,
  ɵinject as inject,
  ɵCRAFT_APP_START,
} from '@craft-ts/core/internal';
import { mountCraftComponent, mountCraftComponentOnHost } from './bridge';
import type { HostShowsComponent } from './template-contract';
import { ɵinjectCraftRootComponent } from './craft-host-tokens';
import type { CraftComponent, PropsOf } from './types';

export type BootstrapCraftOptions = {
  /**
   * The result of `craftAppConfig(...)`. Its `providers` already carry the
   * root component, the router and one ɵCRAFT_APP_START per appStart service.
   */
  readonly config: { readonly providers: readonly unknown[] };
  /**
   * Where to mount. Defaults to the first `<craft-root>` in the document, or
   * `document.body` when there is none.
   */
  readonly host?: Element;
  /** Runtime mode for optional diagnostics and development tooling. */
  readonly mode?: CraftRuntimeMode;
};

export type CraftAppRef = {
  readonly injector: CraftInjector;
  destroy(): void;
};

function resolveHost(host: Element | undefined): Element {
  if (host) return host;
  return document.querySelector('craft-root') ?? document.body;
}

export function ɵcreateCraftApplicationInjector(
  config: BootstrapCraftOptions['config'],
  additionalProviders: readonly unknown[] = [],
  mode: CraftRuntimeMode = 'production',
): CraftInjector {
  return createCraftChildInjector(
    [
      ...getCraftRootDefaultProviders(),
      provideCraftRuntimeMode(mode),
      provideComponentRegister(createComponentRegister()),
      ...config.providers,
      ...additionalProviders,
    ],
    createCraftInjector([]),
    'CraftApp',
  );
}

export function ɵrunCraftAppInitializers(
  injector: CraftInjector,
): readonly unknown[] {
  return injector
    .get(ɵCRAFT_APP_START, [])
    .map((initializer) =>
      runInCraftContext(injector, initializer as () => unknown),
    );
}

/**
 * Boots a Craft application: builds the root injector, runs the app-start
 * hooks, then mounts the root component.
 *
 * Creates the app injector, runs app-start hooks, and mounts the root component.
 */
export function bootstrapCraft(options: BootstrapCraftOptions): CraftAppRef {
  const platform = createBrowserPlatform(window);
  const injector = ɵcreateCraftApplicationInjector(
    options.config,
    [provideCraftPlatform(platform)],
    options.mode,
  );

  // appStart hooks run before the first render, so a service that seeds state
  // has done so by the time the root component reads it.
  ɵrunCraftAppInitializers(injector);

  const root = runInCraftContext(
    injector,
    () => ɵinjectCraftRootComponent() as CraftComponent<any>,
  );
  if (!root) {
    throw new Error(
      'bootstrapCraft found no root component. Add provideCraftRootComponent(App) to your app config.',
    );
  }

  const mounted = mountCraftComponent(
    root,
    resolveHost(options.host),
    injector,
  );

  return {
    injector,
    destroy: ɵcreateCraftCleanup([
      () => mounted.destroy(),
      () => platform.history.dispose(),
      () => (injector as { destroy?(): void }).destroy?.(),
    ]),
  };
}

export type BootstrapCraftOnHostOptions<Host, Props> = {
  /** The render target: a terminal host, any `CraftHost` other than the DOM. */
  readonly host: Host;
  /** The host node to mount into. */
  readonly root: CraftHostNodeOf<Host>;
  /** The app's providers (`craftAppConfig(...).providers` works too). */
  readonly providers?: readonly unknown[];
  readonly props?: Props;
  readonly mode?: CraftRuntimeMode;
};

/**
 * Boots a Craft application on a host other than the DOM: builds the root
 * injector, runs the app-start hooks, then mounts `component` on `host`.
 *
 * The component is passed here rather than through the config so its tags
 * stay in its type: when the host types its vocabulary, a component that
 * renders another tag does not compile. No browser platform is provided
 * (no `window`, no history).
 *
 * @experimental Mounting on a custom host is an experiment: its behaviour
 * (cleanup, capabilities, input) may still change in a minor release.
 */
export function bootstrapCraftOnHost<
  Component extends CraftComponent<any>,
  Host extends CraftHost<any>,
>(
  component: Component &
    HostShowsComponent<Component, CraftHostVocabularyOf<Host>>,
  options: BootstrapCraftOnHostOptions<Host, PropsOf<Component>>,
): CraftAppRef {
  const injector = ɵcreateCraftApplicationInjector(
    { providers: options.providers ?? [] },
    [],
    options.mode,
  );
  const destroyInjector = () => (injector as { destroy?(): void }).destroy?.();
  let mounted: ReturnType<typeof mountCraftComponentOnHost>;
  try {
    ɵrunCraftAppInitializers(injector);
    // Takes back its own nodes and injector when it throws.
    mounted = mountCraftComponentOnHost(
      component as never,
      options.host,
      options.root,
      injector,
      options.props ?? ({} as PropsOf<Component>),
    );
  } catch (error) {
    // The caller gets no app to destroy: what started runs its cleanup now.
    destroyInjector();
    throw error;
  }
  return {
    injector,
    destroy: ɵcreateCraftCleanup([() => mounted.destroy(), destroyInjector]),
  };
}

/** Re-exported so apps can reach the boot injector without importing core. */
export { inject as ɵbootstrapInject };
