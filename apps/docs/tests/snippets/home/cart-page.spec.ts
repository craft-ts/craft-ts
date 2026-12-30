// @vitest-environment jsdom
import {
  bootstrapCraft,
  craftComponent,
  CraftRouterOutlet,
  div,
  heading,
  loadCraftComponent,
  p,
  provideCraftRootComponent,
  renderCraftComponent,
} from '@craft-ts/component';
import {
  craftAppConfig,
  craftRoute,
  craftRoutes,
  provideCraftRouter,
  withProviders,
  type CraftAppMissing,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { useSnippetHarness } from '../snippet-harness';
import { Cart, CartPage } from './cart-page';
import home from '../../../index.md?raw';

useSnippetHarness();

/** What the home page shows as the error. The type test below freezes it. */
const MESSAGE =
  'Missing provider for the cart service in path: "cart". Fix: withProviders(() => [provideCart()])';

/** The same page, without `provideCart()`. */
const Unprovided = craftComponent('CartPage', () =>
  div([heading('Cart'), p(Cart.quantity.summary)]),
);

describe('the example of the home page', () => {
  it('renders the cart and adds one', async () => {
    const rendered = await renderCraftComponent(CartPage);
    const text = () => rendered.element.querySelector('p')?.textContent;

    expect(text()).toBe('1 items: €12');
    rendered.element.querySelector('button')?.click();
    await Promise.resolve();
    expect(text()).toBe('2 items: €24');
    rendered.destroy();
  });

  it('fails the start call without provideCart()', () => {
    const { cartRoutes } = craftRoutes('cart', [
      craftRoute('cart', {
        ...loadCraftComponent(async () => Unprovided),
      }),
    ]);
    const App = craftComponent('App', () => CraftRouterOutlet());
    const config = craftAppConfig().pipe(
      withProviders(() => [
        provideCraftRootComponent(App),
        provideCraftRouter(cartRoutes.toRoutes()),
      ]),
    );
    expectTypeOf<
      CraftAppMissing<typeof config>
    >().toEqualTypeOf<'Missing provider for the cart service in path: "cart". Fix: withProviders(() => [provideCart()])'>();

    // Never called: compiling the call is what is under test.
    const start = () =>
      // @ts-expect-error the start call refuses a page whose service is missing.
      bootstrapCraft({ config });
    expect(start).toBeTypeOf('function');
  });

  it('shows that message on the home page', () => {
    expect(home).toContain(
      `is not assignable to type\n'${JSON.stringify(MESSAGE)}'.`,
    );
  });
});
