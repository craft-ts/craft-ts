// @vitest-environment jsdom
import {
  craftMethod,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
} from '@craft-ts/core';
import { afterEach, expect, it } from 'vitest';
import {
  button,
  craftComponent,
  CraftRouterOutlet,
  div,
  hydrateCraft,
  loadCraftComponent,
  main,
  provideCraftRootComponent,
  renderCraft,
} from '../index';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    NavigateWhenSsr: readonly ({ path: 'nws/pay' } | { path: 'nws/thanks' })[];
  }
}

/** How many times the reaction was asked. */
let asked = 0;

const { Order, provideOrder } = craftService(
  { name: 'Order', providedIn: 'toProvide' },
  function* () {
    yield* state('paid', false, function* ({ set }) {
      yield* craftMethod('markPaid', (paid: boolean) => set(paid));
    });
  },
);
const Pay = craftComponent('NwsPay', () =>
  main([
    'NwsPay',
    button(
      { type: 'button', class: 'pay', click: () => Order.paid.markPaid(true) },
      'Pay',
    ),
  ]),
);
const Thanks = craftComponent('NwsThanks', () => main('NwsThanks'));
const App = craftComponent('NwsApp', () => div([CraftRouterOutlet()]));

const { nwsRoutes } = craftRoutes('nws', [
  craftRoute('nws/pay', {
    ...loadCraftComponent(async () => Pay),
    navigateWhen: {
      orderPaid: function* () {
        asked++;
        return (yield* Order.paid()) ? { to: 'nws/thanks' } : undefined;
      },
    },
  }).withProviders(() => [provideOrder()]),
  craftRoute('nws/thanks', { ...loadCraftComponent(async () => Thanks) }),
]);
const config = uncheckedAppConfig({
  providers: [
    provideCraftRootComponent(App),
    provideCraftRouter(nwsRoutes.toRoutes()),
  ],
});

afterEach(() => window.history.replaceState(null, '', '/'));

it('is left to the browser, which follows it once it has taken over the page', async () => {
  const { html } = await renderCraft({ config, url: '/nws/pay' });
  expect(html).toContain('NwsPay');
  expect(asked).toBe(0);

  window.history.replaceState(null, '', '/nws/pay');
  document.body.innerHTML = html;
  const host = document.querySelector('craft-root')!;
  const hydrated = hydrateCraft({ config, host });
  await expect.poll(() => asked).toBeGreaterThan(0);
  expect(hydrated.mismatches).toEqual([]);
  expect(window.location.pathname).toBe('/nws/pay');

  host.querySelector<HTMLElement>('.pay')!.click();
  await expect.poll(() => window.location.pathname).toBe('/nws/thanks');
  await expect.poll(() => host.textContent).toContain('NwsThanks');
  hydrated.destroy();
});
