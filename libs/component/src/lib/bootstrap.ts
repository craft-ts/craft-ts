import {
  provideComponentRegister,
  provideCraftPlatform,
  provideCraftRuntimeMode,
  createBrowserPlatform,
  createComponentRegister,
  createCraftInjector,
  isCraftDevMode,
  runInCraftContext,
  type CheckedAppConfig,
  type CraftHost,
  type CraftHostNodeOf,
  type CraftHostVocabularyOf,
  type CraftInjector,
  type CraftRuntimeMode,
} from '@craft-ts/core';
import {
  ɵappStartCompletion,
  ɵcreateCraftCleanup,
  ɵrunCraftCleanups,
  ɵcreateCraftChildInjector as createCraftChildInjector,
  ɵgetCraftRootDefaultProviders as getCraftRootDefaultProviders,
  ɵinject as inject,
  ɵCRAFT_APP_START,
} from '@craft-ts/core/internal';
import { mountCraftComponent, mountCraftComponentOnHost } from './bridge';
import type { HostShowsComponent } from './template-contract';
import { ɵinjectCraftRootComponent } from './craft-host-tokens';
import type { CraftComponent, PropsOf } from './types';

/** What an application starts from: the result of `craftAppConfig(...)`. */
export type CraftBootConfig = { readonly providers: readonly unknown[] };

export type BootstrapCraftOptions<Config = CraftBootConfig> = {
  /**
   * The result of `craftAppConfig(...)`. Its `providers` already carry the
   * root component, the router and one ɵCRAFT_APP_START per appStart service.
   */
  readonly config: Config;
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
  /**
   * Resolves once the root component is mounted: at once, unless a start
   * function returned a promise or a stream. Rejects when the start work or
   * the mount that follows it fails; the app is then already cleaned up.
   * Resolves without mounting when `destroy()` is called first.
   */
  readonly ready: Promise<void>;
  destroy(): void;
};

const START_WARNING_MS = 10_000;

function resolveHost(host: Element | undefined): Element {
  if (host) return host;
  return document.querySelector('craft-root') ?? document.body;
}

export function ɵcreateCraftApplicationInjector(
  config: CraftBootConfig,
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

/** Runs the start functions, then mounts: at once when nothing is pending. */
export function ɵstartCraftApp(options: {
  readonly injector: CraftInjector;
  /** Mounts the root component and returns what unmounts it. */
  readonly mount: () => () => void;
  /** Released after the unmount, in order. */
  readonly release: readonly (() => void)[];
}): CraftAppRef {
  const { injector, mount, release } = options;
  let unmount: (() => void) | undefined;
  let closed = false;
  let warning: ReturnType<typeof setTimeout> | undefined;
  /** Settles `ready` when the app is destroyed during the wait. */
  let cancelWait: (() => void) | undefined;
  const cleanup = ɵcreateCraftCleanup([
    () => {
      closed = true;
      clearTimeout(warning);
    },
    () => unmount?.(),
    ...release,
  ]);
  const destroy = () => {
    cancelWait?.();
    cleanup();
  };
  const fail = (error: unknown): never => {
    // The caller gets no app to destroy: what started is cleaned up now.
    ɵrunCraftCleanups([
      () => {
        throw error;
      },
      cleanup,
    ]);
    throw error;
  };

  let completion: Promise<void> | undefined;
  try {
    completion = ɵappStartCompletion(ɵrunCraftAppInitializers(injector));
    if (completion === undefined) unmount = mount();
  } catch (error) {
    return fail(error);
  }
  if (completion === undefined) {
    return { injector, ready: Promise.resolve(), destroy };
  }

  if (isCraftDevMode()) {
    warning = setTimeout(() => {
      console.warn(
        'Craft: the app is still waiting for its start work after 10 s, so nothing is rendered yet. Check the promises and streams returned by provideAppStart / onAppStart; a stream must complete.',
      );
    }, START_WARNING_MS);
  }
  const started = completion.then(
    () => {
      clearTimeout(warning);
      if (closed) return;
      try {
        const mounted = mount();
        // A component may have destroyed the app while it was mounting.
        if (closed) mounted();
        else unmount = mounted;
      } catch (error) {
        fail(error);
      }
    },
    (error: unknown) => {
      clearTimeout(warning);
      if (!closed) fail(error);
    },
  );
  const ready = new Promise<void>((resolve, reject) => {
    cancelWait = resolve;
    started.then(resolve, reject);
  });
  return { injector, ready, destroy };
}

/**
 * Boots a Craft application: builds the root injector, runs the app-start
 * hooks, waits for them, then mounts the root component.
 *
 * When a start function returns a promise or a stream, the call returns at
 * once and the root component mounts when all of them are done: see
 * `CraftAppRef.ready`. Otherwise the mount is synchronous.
 */
export function bootstrapCraft<const Config extends CraftBootConfig>(
  options: BootstrapCraftOptions<CheckedAppConfig<Config>>,
): CraftAppRef {
  return ɵbootstrapCheckedCraft({
    ...options,
    config: options.config as CraftBootConfig,
  });
}

/** The start itself, once the types have accepted the configuration. */
export function ɵbootstrapCheckedCraft(
  options: BootstrapCraftOptions,
): CraftAppRef {
  const platform = createBrowserPlatform(window);
  const injector = ɵcreateCraftApplicationInjector(
    options.config,
    [provideCraftPlatform(platform)],
    options.mode,
  );

  // appStart hooks run before the first render, so a service that seeds state
  // has done so by the time the root component reads it.
  return ɵstartCraftApp({
    injector,
    mount: () => {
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
      return () => mounted.destroy();
    },
    release: [
      () => platform.history.dispose(),
      () => (injector as { destroy?(): void }).destroy?.(),
    ],
  });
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
 * injector, runs the app-start hooks, waits for them, then mounts `component`
 * on `host`.
 *
 * A promise or a stream returned by a start function delays the mount: see
 * `CraftAppRef.ready`.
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
  return ɵstartCraftApp({
    injector,
    mount: () => {
      // Takes back its own nodes and injector when it throws.
      const mounted = mountCraftComponentOnHost(
        component as never,
        options.host,
        options.root,
        injector,
        options.props ?? ({} as PropsOf<Component>),
      );
      return () => mounted.destroy();
    },
    release: [() => (injector as { destroy?(): void }).destroy?.()],
  });
}

/** Re-exported so apps can reach the boot injector without importing core. */
export { inject as ɵbootstrapInject };
