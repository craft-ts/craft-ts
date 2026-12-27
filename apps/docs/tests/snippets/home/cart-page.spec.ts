// @vitest-environment jsdom
import { craftComponent, p, renderCraftComponent } from '@craft-ts/component';
import type { CanRun, ComponentDepsOf, RouteCheckedDI } from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { useSnippetHarness } from '../snippet-harness';
import { Cart, CartPage } from './cart-page';
import home from '../../../index.md?raw';

useSnippetHarness();

/** What the home page shows as the error. The type test below freezes it. */
const MESSAGE =
  'Missing provider for the cart service in component: cart. Fix: withProviders(() => [provideCart()])';

/** The same page, without `provideCart()`. */
const Unprovided = craftComponent('CartPage', () => p(Cart.quantity.summary));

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

  it('fails the route check without provideCart()', () => {
    type Proof = RouteCheckedDI<
      ComponentDepsOf<typeof Unprovided>,
      'CraftRouter',
      never,
      'component: cart'
    >;
    expectTypeOf<Proof>().toEqualTypeOf<
      [
        'Missing provider for the cart service in component: cart. Fix: withProviders(() => [provideCart()])',
      ]
    >();
    // @ts-expect-error the route check refuses a page whose service is missing.
    type _CannotRun = CanRun<Proof>;
  });

  it('shows that message on the home page', () => {
    expect(home).toContain(
      `Type '["${MESSAGE}"]'\ndoes not satisfy the constraint 'true'.`,
    );
  });
});
