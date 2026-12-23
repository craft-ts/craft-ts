import { provideCraftRootComponent } from '@craft-ts/component';
import {
  craftAppConfig,
  provideCorrelationIdTracking,
  provideTakeAppSnapshot,
  withProviders,
} from '@craft-ts/core';
import StreamDemo from './stream-demo';
import { provideDemoStreamTrace } from './trace-log';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    provideCorrelationIdTracking(),
    provideDemoStreamTrace(),
    // oxlint-disable-next-line craft-ts/prefer-browser-boundaries
    provideTakeAppSnapshot((reports) => console.warn('App snapshot:', reports)),
    provideCraftRootComponent(StreamDemo),
  ]),
);
