import { craftAppConfig, withProviders } from '@craft-ts/core';

// Compiled in tsconfig.public-surface.json without the app-start augmentation.
craftAppConfig().pipe(withProviders(() => []));
craftAppConfig({});
// @ts-expect-error Providers must be added with withProviders in pipe.
craftAppConfig({ providers: [] });
const legacy = { providers: [] };
// @ts-expect-error The old shape is also rejected through a variable.
craftAppConfig(legacy);
