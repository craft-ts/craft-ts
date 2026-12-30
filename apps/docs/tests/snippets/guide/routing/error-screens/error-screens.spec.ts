// @vitest-environment jsdom
import { renderCraftComponent } from '@craft-ts/component/testing';
import { ɵinjectCraftRouterRuntime } from '@craft-ts/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

import {
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  provideCraftRouter,
  withErrorComponent,
  withRouteLoadError,
  craftAppConfig,
  withProviders,
  type CraftRouteExceptionType,
} from '@craft-ts/core';
import {
  bootstrapCraft,
  craftComponent,
  CraftRouterOutlet,
  heading,
  loadCraftComponent,
  provideCraftRootComponent,
} from '@craft-ts/component';

import { MyGlobalErrorScreen } from './global-error-screen';
import { MyRouteLoadErrorScreen } from './route-load-error-screen';

const Home = craftComponent('Home', () => heading('Home'));
const homePage = loadCraftComponent(async () => Home);
// A chunk the browser never receives.
const missingPage = loadCraftComponent(
  (): Promise<typeof Home> =>
    Promise.reject(
      new TypeError('Failed to fetch dynamically imported module'),
    ),
);

export const { appRoutes } = craftRoutes('app', [
  craftRoute('', homePage),
  craftRoute(
    'disabled',
    {
      ...homePage,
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
  craftRoute('broken', missingPage),
]);

// What the lint rule writes for the routes that call `globalError()`.
declare module '@craft-ts/core' {
  interface CraftGlobalExceptionRegistry {
    disabled: {
      USER_DISABLED: CraftRouteExceptionType<
        typeof appRoutes,
        'disabled',
        'USER_DISABLED'
      >;
    };
  }
}

export const providers = provideCraftRouter(
  appRoutes.toRoutes(),
  withErrorComponent({ component: MyGlobalErrorScreen }),
  withRouteLoadError({
    component: MyRouteLoadErrorScreen,
    retry: { attempts: 1, delayMs: 250 },
  }),
);

// The start call checks the two screens with the services of the app.
const App = craftComponent('App', () => CraftRouterOutlet());
export const appConfig = craftAppConfig().pipe(
  withProviders(() => [provideCraftRootComponent(App), providers]),
);
export const start = () => bootstrapCraft({ config: appConfig });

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

  it('renders the component of load errors when a chunk never arrives', async () => {
    expect(await visit('/broken')).toContain(
      'Failed to load component for route "broken"',
    );
  });
});
