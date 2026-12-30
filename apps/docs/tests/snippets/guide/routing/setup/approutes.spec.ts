// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region approutes
import {
  bootstrapCraft,
  craftComponent,
  CraftRouterOutlet,
  heading,
  loadCraftComponent,
  provideCraftRootComponent,
} from '@craft-ts/component';
import {
  craftAppConfig,
  craftRoute,
  craftRoutes,
  provideCraftRouter,
  withProviders,
} from '@craft-ts/core';

const Home = craftComponent('Home', () => heading('Home'));
const App = craftComponent('App', () => CraftRouterOutlet());

export const { appRoutes } = craftRoutes('app', [
  craftRoute(
    '',
    loadCraftComponent(async () => Home),
  ),
]);

export const appConfig = craftAppConfig().pipe(
  withProviders(() => [
    provideCraftRootComponent(App),
    provideCraftRouter(appRoutes.toRoutes()),
  ]),
);

// The type check of this call is the check of the routes.
export const start = () => bootstrapCraft({ config: appConfig });
// #endregion approutes

describe('guide/routing/setup.md #approutes', () => {
  it('loads the documented snippet', () => {
    expect(start).toBeTypeOf('function');
  });
});
