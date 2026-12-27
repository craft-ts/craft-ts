import { bootstrapCraft, provideCraftRootComponent } from '@craft-ts/component';
import { craftAppConfig, withProviders } from '@craft-ts/core';

import { App } from './valid.js';
import 'virtual:craft-style.css';

// No `mode`: the published code has to find out from the build that this is
// production.
bootstrapCraft({
  config: craftAppConfig().pipe(
    withProviders(() => [provideCraftRootComponent(App)]),
  ),
});
