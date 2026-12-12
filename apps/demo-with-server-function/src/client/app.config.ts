import { provideCraftRootComponent } from '@craft-ts/component';
import {
  craftAppConfig,
  provideAppStart,
  provideCraftRouter,
  provideDefaultServerFunctionTransport,
  withProviders,
} from '@craft-ts/core';
import { provideCraftDevTools } from '@craft-ts/core/devtools';
import { installCraftEffectBridge, provideLayer } from '@craft-ts/effect';
import { AppShell } from './app-shell';
import { appRoutes } from './app.routes';
import { provideClaimedUserId } from '../shared/claimed-user-id';
import {
  clientAuthenticatedUser,
  ClientCurrentUserLive,
} from './authenticated-user';

const developmentProviders = import.meta.env.DEV ? provideCraftDevTools() : [];

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...developmentProviders,
    provideCraftRootComponent(AppShell),
    provideCraftRouter(appRoutes.toRoutes()),
    provideDefaultServerFunctionTransport(),
    // Ce que le navigateur annonce de lui-même au serveur. Le serveur ne le
    // croit pas sur parole : il le revalide et le confronte à sa session.
    provideClaimedUserId(() => clientAuthenticatedUser.id),
    provideLayer(ClientCurrentUserLive),
    provideAppStart(() => {
      installCraftEffectBridge();
    }),
  ]),
);
