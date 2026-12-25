// @vitest-environment jsdom
import { CraftRouterOutlet } from '@craft-ts/component';
import { renderCraftComponent } from '@craft-ts/component/testing';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region global-screen
import { craftComponent, div, h1 } from '@craft-ts/component';
import { CraftGlobalError, craftComputed } from '@craft-ts/core';

export const MyGlobalErrorScreen = craftComponent(
  'MyGlobalErrorScreen',
  function* () {
    // A signal of the active exception, or null.
    const error = yield* CraftGlobalError();

    const message = yield* craftComputed('message', function* () {
      switch (error()?._tag) {
        case 'USER_DISABLED':
          return 'This account is disabled.';
        default:
          return 'Something went wrong.';
      }
    });

    return div(h1(message));
  },
);
// #endregion global-screen

// #region load-screen
import { button, h2, p } from '@craft-ts/component';
import {
  CraftRouteLoadError,
  CraftRouteLoadRecovery,
  craftMethod,
} from '@craft-ts/core';

export const MyRouteLoadErrorScreen = craftComponent(
  'MyRouteLoadErrorScreen',
  function* () {
    const error = yield* CraftRouteLoadError();
    const recovery = yield* CraftRouteLoadRecovery();

    const message = yield* craftComputed('loadMessage', function* () {
      const current = error();
      return current
        ? `Failed to load ${current.payload.phase} for route "${current.payload.routePath}" after ${current.payload.attempt} attempts.`
        : 'The requested route chunk could not be loaded.';
    });
    const retry = yield* craftMethod('retry', function* () {
      void recovery.retry();
    });
    const reload = yield* craftMethod('reload', function* () {
      recovery.reload();
    });

    return div([
      h2('Route could not be loaded'),
      p(message),
      button('retry', { click: retry }, 'Retry route load'),
      button('reload', { click: reload }, 'Reload app'),
    ]);
  },
);
// #endregion load-screen

// #region register
import {
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  provideCraftRouter,
  withErrorComponent,
  withRouteLoadError,
} from '@craft-ts/core';
import { heading, loadCraftComponent } from '@craft-ts/component';

const Home = craftComponent('Home', () => heading('Home'));

export const { appRoutes } = craftRoutes('app', [
  craftRoute('', loadCraftComponent(async () => Home)),
  craftRoute(
    'disabled',
    {
      ...loadCraftComponent(async () => Home),
      canActivate: function* () {
        return craftException({ _tag: 'USER_DISABLED' });
      },
    },
    {
      USER_DISABLED: craftExceptionHandler(function* ({ globalError }) {
        return globalError();
      }),
    },
  ),
  craftRoute(
    'broken',
    loadCraftComponent(async (): Promise<typeof Home> => {
      throw new TypeError('Failed to fetch dynamically imported module');
    }),
  ),
]);

export const providers = provideCraftRouter(
  appRoutes.toRoutes(),
  withErrorComponent({ component: MyGlobalErrorScreen }),
  withRouteLoadError({
    component: MyRouteLoadErrorScreen,
    retry: { attempts: 1, delayMs: 250 },
  }),
);
// #endregion register

// #region workaround
export const providersShowingLoadFailures = provideCraftRouter(
  appRoutes.toRoutes(),
  withErrorComponent({ component: MyRouteLoadErrorScreen }),
);
// #endregion workaround

afterEach(() => document.body.replaceChildren());

describe('guide/routing error screens', () => {
  const visit = async (url: string, from = providers) => {
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: from as never,
    });
    const router = rendered.injector.run(() => ɵinjectCraftRouterRuntime());
    await router?.navigateByUrl(url);
    await new Promise((resolve) => setTimeout(resolve, 800));
    return document.body.textContent;
  };

  it('renders the global error component with the exception', async () => {
    expect(await visit('/disabled')).toBe('This account is disabled.');
  });

  // Known gap: when this fails, the warning of route-load-errors.md is obsolete.
  it('still renders the global component when a chunk never arrives', async () => {
    expect(await visit('/broken')).toBe('Something went wrong.');
  });

  it('reads the load failure from the screen given to withErrorComponent', async () => {
    expect(await visit('/broken', providersShowingLoadFailures)).toContain(
      'Failed to load component for route "broken"',
    );
  });
});
