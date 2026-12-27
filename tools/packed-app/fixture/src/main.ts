import { bootstrapCraft, provideCraftRootComponent } from '@craft-ts/component';
import { craftAppConfig, withProviders } from '@craft-ts/core';

import { App } from './valid.js';
import 'virtual:craft-style.css';

bootstrapCraft({
  config: craftAppConfig().pipe(
    withProviders(() => [provideCraftRootComponent(App)]),
  ),
  mode: import.meta.env.DEV ? 'development' : 'production',
});
