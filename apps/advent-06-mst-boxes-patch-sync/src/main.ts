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
import { boxesRoutes } from './app/app.routes';
import {
  broadcastChannelTransport,
  providePatchTransport,
} from './app/patch-transport';
import 'virtual:craft-style.css';

/** Every tab of this origin joins the same channel: upstream's relay. */
const CHANNEL = 'advent-06-mst-boxes';

const BoxesApp = craftComponent('BoxesApp', () => CraftRouterOutlet());

startCraft({
  config: craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(BoxesApp),
      provideCraftRouter(boxesRoutes.toRoutes(), withHashLocation()),
      providePatchTransport(() => broadcastChannelTransport(CHANNEL)),
    ]),
  ),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
