import { provideCraftRootComponent } from '@craft-ts/component';
import {
  withProviders,
  craftAppConfig,
  provideCraftPublicOrigin,
  provideCraftRouter,
  provideDefaultServerFunctionTransport,
} from '@craft-ts/core';
import { provideCraftDevTools } from '@craft-ts/core/devtools';
import { App } from './app';
import { ssrRoutes } from './app.routes';

const developmentProviders = import.meta.env.DEV ? provideCraftDevTools() : [];

/**
 * Where the lab is published: the canonical links start here. The server reads
 * it from its environment, never from the request.
 */
const publicOrigin = import.meta.env.SSR
  ? (process.env['PUBLIC_ORIGIN'] ?? 'http://localhost:4300')
  : window.location.origin;

/** One configuration for the server render and the browser hydration. */
export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...developmentProviders,
    provideCraftRootComponent(App),
    provideCraftRouter(ssrRoutes.toRoutes()),
    provideDefaultServerFunctionTransport(),
    provideCraftPublicOrigin(publicOrigin),
  ]),
);
