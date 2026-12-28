// @vitest-environment jsdom
// The limits of the route check that /resources/status describes. Each test
// compiles what the page says compiles, and fails at run time where it says so.
import {
  button,
  craftComponent,
  p,
  renderCraftComponent,
} from '@craft-ts/component';
import {
  craftExpose,
  craftService,
  craftUse,
  withProviders,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { useSnippetHarness } from '../snippet-harness';

useSnippetHarness();

const { Price, providePrice } = craftService(
  { name: 'price', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('value', 12);
  },
);

// A second, unrelated service that was given the same name.
const { Price: OtherPrice } = craftService(
  { name: 'price', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('label', 'twelve');
  },
);

describe('the limits of the route check', () => {
  it('takes two services with one name for the same service', async () => {
    const Page = craftComponent('SameName', () => p(OtherPrice.label)).pipe(
      withProviders(() => [providePrice()]),
    );
    type Proof = RouteCheckedDI<
      ComponentDepsOf<typeof Page>,
      'CraftRouter',
      never,
      'component: page'
    >;
    expectTypeOf<Proof>().toEqualTypeOf<true>();

    await expect(renderCraftComponent(Page)).rejects.toThrow(
      'No provider for Craft token',
    );
  });

  it('does not see a service read with craftUse in a callback', async () => {
    let failure: unknown;
    const Page = craftComponent('Callback', () =>
      button(
        'read',
        {
          type: 'button',
          // The mistake under test: both rules refuse it, the type check does not.
          // oxlint-disable-next-line craft-ts/require-craft-method-for-yieldable-callback
          click: () => {
            try {
              // oxlint-disable-next-line craft-ts/require-yieldable-template-method
              craftUse(Price());
            } catch (error) {
              failure = error;
            }
          },
        },
        'Read the price',
      ),
    );
    type Proof = RouteCheckedDI<
      ComponentDepsOf<typeof Page>,
      'CraftRouter',
      never,
      'component: page'
    >;
    expectTypeOf<Proof>().toEqualTypeOf<true>();

    const rendered = await renderCraftComponent(Page);
    rendered.element.querySelector('button')?.click();

    expect(String(failure)).toContain('No provider for Craft token');
    rendered.destroy();
  });
});
