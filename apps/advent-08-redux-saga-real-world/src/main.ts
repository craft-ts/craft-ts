import {
  craftComponent,
  CraftRouterOutlet,
  provideCraftRootComponent,
  startCraft,
} from '@craft-ts/component';
import {
  craftAppConfig,
  provideCraftRouter,
  provideCraftSecurityPolicy,
  withHashLocation,
  withProviders,
} from '@craft-ts/core';
import { githubBrowserRoutes } from './app/app.routes';
import { AVATAR_ORIGINS } from './app/avatar-origins';
import 'virtual:craft-style.css';

const GithubBrowserApp = craftComponent('GithubBrowserApp', () =>
  CraftRouterOutlet(),
);

startCraft({
  config: craftAppConfig().pipe(
    withProviders(() => [
      // Avatars are pictures served by GitHub, not by this page.
      provideCraftSecurityPolicy({
        dom: { allowedResourceOrigins: AVATAR_ORIGINS },
      }),
      provideCraftRootComponent(GithubBrowserApp),
      provideCraftRouter(githubBrowserRoutes.toRoutes(), withHashLocation()),
    ]),
  ),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
