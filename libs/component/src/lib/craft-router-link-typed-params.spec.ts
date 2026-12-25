// @vitest-environment jsdom
import {
  CraftRouterLink,
  craftRoute,
  craftRoutes,
  pathParams,
  provideCraftRouter,
} from '@craft-ts/core';
import { describe, expect, it } from 'vitest';
import { loadCraftComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { a, div, p } from './hyperscript';
import { renderCraftComponent } from './testing';

const orderId = pathParams('orderId', {
  codec: {
    decode: (value: string) => Number(value.slice(2)),
    encode: (value: number) => `o-${value}`,
  },
});

const Home = craftComponent('TypedLinkHome', () =>
  div([
    a({ 'data-link': 'order' }, 'order').pipe(
      CraftRouterLink({
        to: 'typed-link/:orderId',
        params: { orderId: 12 },
      }),
    ),
  ]),
);
const Order = craftComponent('TypedLinkOrder', () => p('order'));

const { typedLinkRoutes } = craftRoutes('typedLink', [
  craftRoute('home', { ...loadCraftComponent(async () => Home) }),
  craftRoute('typed-link/:orderId', {
    ...loadCraftComponent(async () => Order),
    pathParams: { orderId },
  }),
]);

declare module '@craft-ts/core' {
  interface CraftRouterRoutesRegistry {
    TypedLink: readonly {
      path: 'typed-link/:orderId';
      pathParams: { orderId: typeof orderId };
    }[];
  }
}

describe('CraftRouterLink with a decoded path param', () => {
  it('renders the encoded href', async () => {
    window.history.replaceState(null, '', '/home');
    const rendered = await renderCraftComponent(CraftRouterOutlet as never, {
      providers: provideCraftRouter(typedLinkRoutes.toRoutes()) as never,
    });

    await expect
      .poll(() =>
        rendered.element
          .querySelector('[data-link="order"]')
          ?.getAttribute('href'),
      )
      .toBe('/typed-link/o-12');
  });

  it('refuses a string', () => {
    const refused = () =>
      CraftRouterLink({
        to: 'typed-link/:orderId',
        // @ts-expect-error the codec decodes a number
        params: { orderId: 'abc' },
      });

    expect(refused).toBeTypeOf('function');
  });
});
