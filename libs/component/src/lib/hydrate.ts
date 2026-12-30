import {
  provideCraftHydrationRuntime,
  provideCraftPlatform,
  runInCraftContext,
  createBrowserDomAdapter,
  createBrowserPlatform,
  createCraftRenderIdentity,
  primeCraftTransferSnapshot,
  type CheckedAppConfig,
  type CraftTransferSnapshot,
} from '@craft-ts/core';
import {
  ɵrunCraftCleanups,
  ɵinjectCraftAppState,
  ɵCRAFT_HEAD_STORE,
  ɵinjectCraftPrimitiveRegistry,
  ɵinjectCraftSecurityPolicy,
  ɵCRAFT_FORM_RESULT_SELECTOR,
} from '@craft-ts/core/internal';
import {
  type CraftAppRef,
  type BootstrapCraftOptions,
  type CraftBootConfig,
  ɵcreateCraftApplicationInjector,
  ɵstartCraftApp,
} from './bootstrap';
import { ɵinjectCraftRootComponent } from './craft-host-tokens';
import {
  mountInterpretedComponentWithOptions,
  type MountedCraftComponent,
} from './render/interpreter';
import {
  createHydrationCursor,
  type HydrationMismatchError,
} from './render/hydration';
import { CRAFT_TRANSFER_SCRIPT_ID } from './server-render';
import { capturePreHydrationInput } from './pre-hydration-input';
import { CRAFT_COMPONENT, type CraftComponent } from './types';

export type HydrateCraftOptions<
  Config = CraftBootConfig,
  Props extends object = object,
> = BootstrapCraftOptions<Config> &
  Readonly<{
    snapshot?: CraftTransferSnapshot;
    props?: Props;
    onMismatch?: (error: HydrationMismatchError) => void;
    removeTransferScript?: boolean;
  }>;

export type HydratedCraftAppRef = CraftAppRef &
  Readonly<{
    mismatches: readonly HydrationMismatchError[];
  }>;

/** A path such as `//site` names another origin: the address then stays. */
function restoreAddress(win: Window, path: string): void {
  try {
    win.history.replaceState(win.history.state, '', path);
  } catch {
    // Refused by the browser; the application still has to start.
  }
}

/**
 * Claims server DOM, restores state, then attaches bindings and listeners.
 *
 * A promise or a stream returned by a start function delays the claim: the
 * server HTML stays visible but inert until `ready` resolves.
 */
export function hydrateCraft<
  const Config extends CraftBootConfig,
  Props extends object = {},
>(
  options: HydrateCraftOptions<
    CheckedAppConfig<Config, Extract<keyof Props, string>>,
    Props
  >,
): HydratedCraftAppRef {
  const host =
    options.host ?? document.querySelector('craft-root') ?? document.body;
  const win = host.ownerDocument.defaultView ?? window;
  // A refused post is answered at the form's endpoint: the router must find
  // the address of the page the server rendered.
  const formPath = host.ownerDocument
    .querySelector(ɵCRAFT_FORM_RESULT_SELECTOR)
    ?.getAttribute('data-path');
  if (formPath) restoreAddress(win, formPath);
  const platform = createBrowserPlatform(win, { hydrating: true });
  const hydrationRuntime = createHydrationRuntime();
  const injector = ɵcreateCraftApplicationInjector(
    options.config as CraftBootConfig,
    [
      provideCraftPlatform(platform),
      provideCraftHydrationRuntime(hydrationRuntime),
    ],
    options.mode,
  );
  const mismatches: HydrationMismatchError[] = [];
  const released = new AbortController();
  const release = [
    () => released.abort(),
    () => platform.history.dispose(),
    () => (injector as { destroy?(): void }).destroy?.(),
  ];
  // Primed before the start functions: they read the restored state.
  try {
    const snapshot =
      options.snapshot ?? readTransferSnapshot(host.ownerDocument);
    if (snapshot) {
      primeCraftTransferSnapshot(
        runInCraftContext(injector, () => ɵinjectCraftPrimitiveRegistry()),
        snapshot,
        runInCraftContext(injector, () => ɵinjectCraftSecurityPolicy())
          .transfer,
      );
    }
  } catch (error) {
    ɵrunCraftCleanups([
      () => {
        throw error;
      },
      ...release,
    ]);
    throw error;
  }

  const mount = () => {
    const root = runInCraftContext(
      injector,
      () => ɵinjectCraftRootComponent() as CraftComponent<object> | null,
    );
    if (!root) {
      throw new Error(
        'hydrateCraft found no root component. Add provideCraftRootComponent(App) to your app config.',
      );
    }
    const identity = createCraftRenderIdentity([root[CRAFT_COMPONENT].name, 0]);
    const cursor = createHydrationCursor(
      host,
      (error) => {
        mismatches.push(error);
        options.onMismatch?.(error);
      },
      identity.hydrationKey,
    );
    const headStore = runInCraftContext(injector, () =>
      ɵinjectCraftAppState(ɵCRAFT_HEAD_STORE),
    );
    headStore.beginHydration();
    // Read before the bindings write the state over it.
    const replayInput = capturePreHydrationInput(host, released.signal);
    const mounted: MountedCraftComponent<object> =
      mountInterpretedComponentWithOptions(
        root,
        host,
        injector,
        (options.props ?? {}) as object,
        {
          renderer: createBrowserDomAdapter(host.ownerDocument),
          mode: 'hydrate',
          identity,
          hydration: cursor,
          emitHydrationKeys: true,
        },
      );
    const finishHydration = () => {
      cursor.finish();
      (platform as { hydrating: boolean }).hydrating = false;
      headStore.endHydration();
      if (options.removeTransferScript !== false) {
        host.ownerDocument.getElementById(CRAFT_TRANSFER_SCRIPT_ID)?.remove();
      }
      replayInput();
    };
    if (hydrationRuntime.hasPending()) {
      void hydrationRuntime.whenSettled().then(() => {
        queueMicrotask(finishHydration);
      });
    } else {
      finishHydration();
    }
    return () => mounted.destroy();
  };

  return { ...ɵstartCraftApp({ injector, mount, release }), mismatches };
}

function createHydrationRuntime() {
  let pending = 0;
  let waiters: (() => void)[] = [];

  const settle = () => {
    pending -= 1;
    if (pending !== 0) return;
    const current = waiters;
    waiters = [];
    current.forEach((resolve) => resolve());
  };

  return {
    track(_source: string, work: PromiseLike<unknown>) {
      pending += 1;
      Promise.resolve(work).then(settle, settle);
    },
    hasPending() {
      return pending > 0;
    },
    whenSettled() {
      if (pending === 0) return Promise.resolve();
      return new Promise<void>((resolve) => waiters.push(resolve));
    },
  };
}

function readTransferSnapshot(
  documentRef: Document,
): CraftTransferSnapshot | undefined {
  const script = documentRef.getElementById(CRAFT_TRANSFER_SCRIPT_ID);
  if (!script?.textContent) return undefined;
  return JSON.parse(script.textContent) as CraftTransferSnapshot;
}
