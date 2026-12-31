// @vitest-environment jsdom
/** A server render waits for every source the guard reads, one after another. */
import {
  CraftRouterOutlet,
  craftComponent,
  div,
  heading,
  provideCraftRootComponent,
  renderCraft,
} from '@craft-ts/component';
import {
  craftComputed,
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  query,
} from '@craft-ts/core';
import { expect, it } from 'vitest';

const { Access } = craftService(
  { name: 'Access', providedIn: 'global' },
  function* () {
    const account = yield* query('account', {
      params: () => 'me',
      loader: async () => ({ active: true }),
    });
    const plan = yield* query('plan', {
      params: () => 'me',
      loader: async () => ({ paid: true }),
    });
    yield* craftComputed('allowed', function* () {
      const me = yield* account.settledValue();
      const offer = yield* plan.settledValue();
      return me.active && offer.paid;
    });
  },
);

const Page = craftComponent('SsrReports', () => heading('Reports'));

const App = craftComponent('SsrApp', () => div([CraftRouterOutlet()]));

const { reportRoutes } = craftRoutes('report', [
  craftRoute(
    'reports',
    {
      component: Page,
      canActivate: function* () {
        return (yield* Access.allowed())
          ? true
          : craftException({ _tag: 'NOT_ALLOWED' });
      },
    },
    {
      NOT_ALLOWED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/');
      }),
    },
  ),
]);

it('renders a page whose guard reads two sources through a computed', async () => {
  const { rootHtml } = await renderCraft({
    config: {
      providers: [
        provideCraftRootComponent(App),
        provideCraftRouter(reportRoutes.toRoutes()),
      ] as const,
    },
    url: '/reports',
    securityPolicy: { transfer: { mode: 'allowlist', allow: [] } },
    timeoutMs: 1000,
  });

  expect(rootHtml).toContain('Reports');
});
