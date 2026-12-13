import {
  craftComponent,
  CraftRouterOutlet,
  provideCraftRootComponent,
  startCraft,
} from '@craft-ts/component';
import {
  craftAppConfig,
  provideCraftRouter,
  withHashLocation,
  withProviders,
} from '@craft-ts/core';
import { issueSearchRoutes } from './app/app.routes';
import 'virtual:craft-style.css';

const IssueSearchApp = craftComponent('IssueSearchApp', () =>
  CraftRouterOutlet(),
);

startCraft({
  config: craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(IssueSearchApp),
      provideCraftRouter(issueSearchRoutes.toRoutes(), withHashLocation()),
    ]),
  ),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
