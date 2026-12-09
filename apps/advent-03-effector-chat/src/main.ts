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
import { adventChatRoutes } from './app/app.routes';
import 'virtual:craft-style.css';

const AdventChatApp = craftComponent('AdventChatApp', () =>
  CraftRouterOutlet(),
);

startCraft({
  config: craftAppConfig({
    providers: [
      provideCraftRootComponent(AdventChatApp),
      provideCraftRouter(adventChatRoutes.toRoutes(), withHashLocation()),
    ],
  }),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
