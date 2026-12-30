import {
  craftRoute,
  craftRoutes,
  craftSleep,
  createServerPlatform,
  provideCraftLoading,
  provideCraftPlatform,
  provideCraftRouter,
  withTransitionTimings,
} from '@craft-ts/core';
import {
  bootstrapCraftOnHost,
  craftComponent,
  createCraftTestHost,
  craftTestText,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

/**
 * The entry `built-server.spec.ts` bundles and runs in a process of its own.
 *
 * The outlet shows the pending component 20 ms after a guard starts.
 */
const { builtRoutes, BuiltAccountGuardedData } = craftRoutes('built', [
  craftRoute('account', {
    loadComponent: async (): Promise<never> => Account as never,
    canActivate: function* (route) {
      yield* craftSleep(Number(route.queryParams['ms']));
      return { visitor: String(route.queryParams['visitor']) };
    },
  }),
]);
const Account = craftComponent('BuiltAccount', function* () {
  const user = yield* BuiltAccountGuardedData();
  return p(() => `account of ${user().visitor}.`);
});
const App = craftComponent('BuiltApp', () => div([CraftRouterOutlet()]));
const providers = [
  provideCraftRootComponent(App),
  provideCraftRouter(builtRoutes.toRoutes()),
  provideCraftLoading(withTransitionTimings({ stayMs: 10, blankMs: 10 })),
];

async function request(visitor: string, ms: number): Promise<string> {
  const { html } = await renderCraft({
    // `loadComponent` erases the type of `Account`, whose view reads the guard
    // data of its own route: the check cannot read the route's screen.
    config: uncheckedAppConfig({ providers }),
    url: `/account?visitor=${visitor}&ms=${ms}`,
    // Everything the page loaded is sent: the snapshot is checked too.
    securityPolicy: { transfer: { mode: 'legacy' } },
  });
  return html;
}

/** What an outlet mounted for good shows while the guard runs. */
async function pendingText(): Promise<string> {
  const host = createCraftTestHost();
  const root = host.createElement('main');
  const app = bootstrapCraftOnHost(
    App as never,
    {
      host,
      root,
      providers: [
        ...providers,
        provideCraftPlatform(
          createServerPlatform({ url: '/account?visitor=ana&ms=60000' }),
        ),
      ],
    } as never,
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  const text = craftTestText(root);
  app.destroy();
  return text;
}

const scenarios: Record<string, () => Promise<unknown>> = {
  alone: () => request('ana', 100),
  overlapping: () =>
    Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        request(`v${index}`, (index % 4) * 40),
      ),
    ),
  pending: pendingText,
};

// No `uncaughtException` handler: an error outside the renders ends the process.
const scenario = scenarios[process.argv[2] ?? ''];
process.stdout.write(JSON.stringify(await scenario?.()));
process.exit(0);
