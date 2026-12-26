// #region minimal
import { provideSendContextToAi } from '@craft-ts/ai';
import { craftAppConfig, withProviders } from '@craft-ts/core';

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    // Recording starts with the application: keep it out of production.
    ...(import.meta.env.DEV ? provideSendContextToAi({}) : []),
  ]),
);
// #endregion minimal
