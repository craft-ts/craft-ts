import { provideCraftRootComponent } from '@craft-ts/component';
import {
  craftAppConfig,
  provideAppStart,
  type AppProvidedDependencyValuesOf,
  type CanRun,
  withProviders,
} from '@craft-ts/core';
import { provideCraftDevTools } from '@craft-ts/core/devtools';
import {
  installCraftEffectBridge,
  provideLayer,
  type EffectRequirementsCheckedDI,
} from '@craft-ts/effect';
import type { Effect } from 'effect';
import QuickstartTaskPage from './task-page';
import { loadTask, TaskRepositoryLive } from './task-domain';

const developmentProviders = import.meta.env.DEV ? provideCraftDevTools() : [];

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    ...developmentProviders,
    provideCraftRootComponent(QuickstartTaskPage),
    provideLayer(TaskRepositoryLive),
    provideAppStart(() => {
      installCraftEffectBridge();
    }),
  ]),
);

export type AppProvidedEffectServices = AppProvidedDependencyValuesOf<
  typeof appConfig
>;

type _CheckLoadTaskRequirements = EffectRequirementsCheckedDI<
  Effect.Services<ReturnType<typeof loadTask>>,
  AppProvidedEffectServices
>;
type _CanRunLoadTask = CanRun<_CheckLoadTaskRequirements>;
