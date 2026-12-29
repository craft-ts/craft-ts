// The start of the home page example, written the way an application writes it:
// compiling the `bootstrapCraft` call is the check.
import {
  bootstrapCraft,
  craftComponent,
  CraftRouterOutlet,
  provideCraftRootComponent,
} from '@craft-ts/component';
import {
  craftAppConfig,
  provideCraftRouter,
  withProviders,
} from '@craft-ts/core';
import { cartRoutes } from './cart.routes';

const App = craftComponent('App', () => CraftRouterOutlet());

export function startCart() {
  return bootstrapCraft({
    config: craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(App),
        provideCraftRouter(cartRoutes.toRoutes()),
      ]),
    ),
  });
}
