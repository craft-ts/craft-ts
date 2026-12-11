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
import { shopRoutes } from './app/app.routes';
import 'virtual:craft-style.css';

const ShoppingCartApp = craftComponent('ShoppingCartApp', () =>
  CraftRouterOutlet(),
);

startCraft({
  config: craftAppConfig({
    providers: [
      provideCraftRootComponent(ShoppingCartApp),
      provideCraftRouter(shopRoutes.toRoutes(), withHashLocation()),
    ],
  }),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
