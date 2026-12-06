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
} from '@craft-ts/core';
import { adventTreeRoutes } from './app/app.routes';
import 'virtual:craft-style.css';

const AdventTreeApp = craftComponent('AdventTreeApp', {}, () =>
  CraftRouterOutlet(),
);

startCraft({
  config: craftAppConfig({
    providers: [
      provideCraftRootComponent(AdventTreeApp),
      provideCraftRouter(adventTreeRoutes.toRoutes(), withHashLocation()),
    ],
  }),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
