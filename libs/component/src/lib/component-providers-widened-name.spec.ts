// `withProviders` takes off a component the services its providers name. A
// provider whose name widened to `string` names none: read as a key, `string`
// would discharge every requirement of the component at once.
import {
  withProviders,
  craftExpose,
  craftService,
  type BrandedServiceProvider,
  type ComponentDepsOf,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftComponent, p } from '../index';

const { Counter, provideCounter } = craftService(
  { name: 'Counter', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('count', 1);
  },
);
const { Audit } = craftService(
  { name: 'Audit', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('log', true);
  },
);

const Panel = craftComponent('WidenedNamePanel', function* () {
  yield* Counter();
  yield* Audit();
  return p('panel');
});

type StillMissing<Component> =
  ComponentDepsOf<Component> extends { missingProvider: infer Missing }
    ? keyof Missing
    : never;

describe('withProviders and the name of a provider', () => {
  it('takes off the service a provider names', () => {
    const Provided = Panel.pipe(withProviders(() => [provideCounter()]));

    expectTypeOf<StillMissing<typeof Panel>>().toEqualTypeOf<
      'Counter' | 'Audit'
    >();
    expectTypeOf<StillMissing<typeof Provided>>().toEqualTypeOf<'Audit'>();
    expect(typeof Provided).toBe('function');
  });

  it('takes nothing off for a provider whose name widened to string', () => {
    const widened: BrandedServiceProvider = provideCounter();
    const Widened = Panel.pipe(withProviders(() => [widened]));

    expectTypeOf<StillMissing<typeof Widened>>().toEqualTypeOf<
      'Counter' | 'Audit'
    >();
    expect(typeof Widened).toBe('function');
  });
});
