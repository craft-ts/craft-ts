import {
  abstract,
  craftExpose,
  craftService,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftComponent } from './component';
import { p } from './hyperscript';

// The route check names a correction only where it is one. Each case below is a
// service a page reads without providing it.

type Check<Component> = RouteCheckedDI<
  ComponentDepsOf<Component>,
  never,
  never,
  'component: page'
>;
type Plain<Name extends string> = [
  `Missing provider for the ${Name} service in component: page`,
];
type Fixed<Name extends string, Helper extends string> = [
  `Missing provider for the ${Name} service in component: page. Fix: withProviders(() => [${Helper}()])`,
];

function* value() {
  yield* craftExpose('value', 1);
}

const lower = craftService({ name: 'cart', providedIn: 'toProvide' }, value);
const upper = craftService({ name: 'Basket', providedIn: 'toProvide' }, value);
const mixed = craftService({ name: 'aPI_v2$', providedIn: 'toProvide' }, value);
const dashed = craftService(
  { name: 'my-cart', providedIn: 'toProvide' },
  value,
);
const accented = craftService({ name: 'café', providedIn: 'toProvide' }, value);
const rooted = craftService(
  { name: 'rooted', providedIn: 'manuallyProvidedAtRoot' },
  value,
);
const started = craftService(
  { name: 'started', providedIn: 'toProvide', appStart: true },
  value,
);
const configured = craftService(
  { name: 'configured', providedIn: 'toProvide' },
  function* (inputs: { $provided: { start: number } }) {
    yield* craftExpose('value', inputs.$provided.start);
  },
);
const contract = craftService(
  { name: 'contract', providedIn: 'abstract' },
  abstract<{ value: number }>(),
);

describe('the correction of a missing provider', () => {
  it('names the helper craftService creates', () => {
    expect(Object.keys(lower)).toContain('provideCart');
    expect(Object.keys(upper)).toContain('provideBasket');
    expect(Object.keys(mixed)).toContain('provideAPI_v2$');

    const Lower = craftComponent('Lower', () => p(lower.Cart.value));
    const Upper = craftComponent('Upper', () => p(upper.Basket.value));
    const Mixed = craftComponent('Mixed', () => p(mixed.API_v2$.value));
    expectTypeOf<Check<typeof Lower>>().toEqualTypeOf<
      Fixed<'cart', 'provideCart'>
    >();
    expectTypeOf<Check<typeof Upper>>().toEqualTypeOf<
      Fixed<'Basket', 'provideBasket'>
    >();
    expectTypeOf<Check<typeof Mixed>>().toEqualTypeOf<
      Fixed<'aPI_v2$', 'provideAPI_v2$'>
    >();
  });

  it('says nothing when the name is not an identifier', () => {
    const Dashed = craftComponent('Dashed', () => p(dashed['My-cart'].value));
    const Accented = craftComponent('Accented', () => p(accented.Café.value));
    expectTypeOf<Check<typeof Dashed>>().toEqualTypeOf<Plain<'my-cart'>>();
    expectTypeOf<Check<typeof Accented>>().toEqualTypeOf<Plain<'café'>>();
  });

  it('says nothing for a service a component should not provide', () => {
    const Rooted = craftComponent('Rooted', () => p(rooted.Rooted.value));
    const Started = craftComponent('Started', () => p(started.Started.value));
    expectTypeOf<Check<typeof Rooted>>().toEqualTypeOf<Plain<'rooted'>>();
    expectTypeOf<Check<typeof Started>>().toEqualTypeOf<Plain<'started'>>();
  });

  it('says nothing when the provider takes an argument', () => {
    const Configured = craftComponent('Configured', () =>
      p(configured.Configured.value),
    );
    const Twice = craftComponent('Twice', () => [
      p(configured.Configured.value),
      p(configured.Configured.value),
    ]);
    const Abstract = craftComponent('Abstract', function* () {
      const { value } = yield* contract.Contract();
      return p(value);
    });
    expectTypeOf<Check<typeof Configured>>().toEqualTypeOf<
      Plain<'configured'>
    >();
    expectTypeOf<Check<typeof Twice>>().toEqualTypeOf<Plain<'configured'>>();
    expectTypeOf<Check<typeof Abstract>>().toEqualTypeOf<Plain<'contract'>>();
  });
});
