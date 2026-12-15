import { describe, expectTypeOf, it } from 'vitest';
import { craftAppConfig } from './craft-app-config';
import { requiredAppStart } from './craft-app-config.app-start.fixture';
import { provideCraftSecurityPolicy } from './craft-security';
import {
  craftService,
  type NamedBrandedServiceProvider,
} from './craft-service';
import type { ProvidedServiceNames } from './provided-service-names';
import type {
  AppProvidedDependencyValuesOf,
  AppProvidedServiceNamesOf,
} from './route-checked-di';
import { withProviders } from './with-providers';

const { provideA } = craftService(
  { name: 'A', providedIn: 'toProvide' },
  function* () {},
);
const { provideB } = craftService(
  { name: 'B', providedIn: 'toProvide' },
  function* () {},
);
const { provideC } = craftService(
  { name: 'C', providedIn: 'toProvide' },
  function* () {},
);
type PA = ReturnType<typeof provideA>;
type PB = ReturnType<typeof provideB>;
type PC = ReturnType<typeof provideC>;

describe('ProvidedServiceNames', () => {
  it('proves the required members of a fixed list, nested lists included', () => {
    expectTypeOf<ProvidedServiceNames<readonly [PA, PB]>>().toEqualTypeOf<
      'A' | 'B'
    >();
    expectTypeOf<
      ProvidedServiceNames<readonly [readonly [PA], PB]>
    >().toEqualTypeOf<'A' | 'B'>();
    expectTypeOf<
      ProvidedServiceNames<readonly [PA, ...PB[], PC]>
    >().toEqualTypeOf<'A' | 'C'>();
  });

  it('proves nothing a widened or conditional list may leave out', () => {
    expectTypeOf<ProvidedServiceNames<readonly PA[]>>().toEqualTypeOf<never>();
    expectTypeOf<
      ProvidedServiceNames<readonly [PA, PB?]>
    >().toEqualTypeOf<'A'>();
    expectTypeOf<
      ProvidedServiceNames<readonly [PA | PB]>
    >().toEqualTypeOf<never>();
    expectTypeOf<
      ProvidedServiceNames<readonly [...PA[], PB]>
    >().toEqualTypeOf<'B'>();
  });

  it('keeps only the names every possible list proves', () => {
    expectTypeOf<
      ProvidedServiceNames<readonly [PA, PB] | readonly [PA, PC]>
    >().toEqualTypeOf<'A'>();
    expectTypeOf<
      ProvidedServiceNames<readonly [PA, PB] | readonly []>
    >().toEqualTypeOf<never>();
  });

  it('stays cheap on a long provider list', () => {
    type Build<
      Count extends number,
      Acc extends readonly unknown[] = [],
    > = Acc['length'] extends Count
      ? Acc
      : Build<
          Count,
          [
            ...Acc,
            NamedBrandedServiceProvider<
              `S${Acc['length']}`,
              'toProvide',
              { readonly id: Acc['length'] }
            >,
          ]
        >;
    type Many = Build<240>;
    type Names = ProvidedServiceNames<Many>;
    expectTypeOf<
      ['S0' | 'S120' | 'S239'] extends [Names] ? true : false
    >().toEqualTypeOf<true>();
    expectTypeOf<
      ['S240'] extends [Names] ? true : false
    >().toEqualTypeOf<false>();
  });
});

describe('an application with a widened provider', () => {
  it('computes names and values without exceeding the instantiation depth', () => {
    const config = craftAppConfig({ appStart: requiredAppStart }).pipe(
      withProviders(() => [
        provideA(),
        provideCraftSecurityPolicy({
          dom: { allowedResourceOrigins: ['https://example.com'] },
        }),
      ]),
    );
    expectTypeOf<
      Extract<AppProvidedServiceNamesOf<typeof config>, 'A'>
    >().toEqualTypeOf<'A'>();
    expectTypeOf<AppProvidedDependencyValuesOf<typeof config>>().not.toBeAny();
  });
});
