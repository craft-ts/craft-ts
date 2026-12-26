import { provideCraftRootComponent } from '@craft-ts/component';
import {
  withProviders,
  craftAppConfig,
  provideCraftRouter,
  provideDefaultServerFunctionTransport,
} from '@craft-ts/core';
import { provideCraftDevTools } from '@craft-ts/core/devtools';
import { App } from './app';
import { ssrRoutes } from './app.routes';

const developmentProviders = import.meta.env.DEV ? provideCraftDevTools() : [];

/** One configuration for the server render and the browser hydration. */
export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...developmentProviders,
    provideCraftRootComponent(App),
    provideCraftRouter(ssrRoutes.toRoutes()),
    provideDefaultServerFunctionTransport(),
  ]),
);
