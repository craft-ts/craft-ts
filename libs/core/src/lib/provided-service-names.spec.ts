import { describe, expectTypeOf, it } from 'vitest';
import { craftAppConfig } from './craft-app-config';
import { requiredAppStart } from './craft-app-config.app-start.fixture';
import { provideCraftSecurityPolicy } from './craft-security';
import {
  craftService,
  type NamedBrandedServiceProvider,
} from './craft-service';
import { craftExpose } from '../index';
import type { CraftAppConfigResult } from './craft-app-config';
import type { GetServiceDependencies } from './craft-service';
import type { ProvidedServiceNames } from './provided-service-names';
import type {
  AppProvidedDependencyValuesOf,
  AppProvidedServiceNamesOf,
  ValidateCascadeRoutesFile,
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

describe('the DI proof still refuses what is not provided', () => {
  const { A } = craftService(
    { name: 'A', providedIn: 'toProvide' },
    function* () {},
  );
  const { B } = craftService(
    { name: 'B', providedIn: 'toProvide' },
    function* () {
      yield* craftExpose('onlyB', () => 'b');
    },
  );
  const config = craftAppConfig({ appStart: requiredAppStart }).pipe(
    withProviders(() => [
      provideA(),
      provideCraftSecurityPolicy({
        dom: { allowedResourceOrigins: ['https://example.com'] },
      }),
    ]),
  );
  type AppNames = AppProvidedServiceNamesOf<typeof config>;
  type AppValues = AppProvidedDependencyValuesOf<typeof config>;

  type Routes<Needs extends object> = {
    META_DATA: readonly [
      {
        path: 'page';
        deps: {};
        provided: {};
        missingProvider: Needs;
        publicProperties: {};
      },
    ];
  };

  it('accepts a service the application provides', () => {
    expectTypeOf<
      ValidateCascadeRoutesFile<
        AppNames,
        AppValues,
        Routes<{ A: GetServiceDependencies<typeof A> }>
      >
    >().toEqualTypeOf<true>();
  });

  // The `{}` value `provideA()` supplies discharges nothing: a service leaves
  // by its name.
  it('refuses a service nobody provides, with the same message as before', () => {
    expectTypeOf<
      ValidateCascadeRoutesFile<
        AppNames,
        AppValues,
        Routes<{ B: GetServiceDependencies<typeof B> }>
      >
    >().toEqualTypeOf<
      [
        'Missing provider for the B service in path: "page". Fix: withProviders(() => [provideB()])',
      ]
    >();
  });

  it('keeps a service an ancestor route provides', () => {
    type Needs = {
      A: GetServiceDependencies<typeof A>;
      B: GetServiceDependencies<typeof B>;
    };
    expectTypeOf<
      ValidateCascadeRoutesFile<AppNames, never, Routes<Needs>>
    >().toEqualTypeOf<
      [
        'Missing provider for the B service in path: "page". Fix: withProviders(() => [provideB()])',
      ]
    >();
    expectTypeOf<
      ValidateCascadeRoutesFile<AppNames | 'B', never, Routes<Needs>>
    >().toEqualTypeOf<true>();
  });
});

describe('provider lists nested deeper and deeper', () => {
  type Leaf = NamedBrandedServiceProvider<
    'Deep',
    'toProvide',
    { readonly deep: true }
  >;
  type Nest<
    Count extends number,
    Acc extends readonly unknown[] = [],
  > = Acc['length'] extends Count
    ? readonly [Leaf]
    : readonly [Nest<Count, [...Acc, unknown]>];
  type ValuesOf<Providers> = AppProvidedDependencyValuesOf<
    CraftAppConfigResult<Providers & CraftAppConfigResult['providers']>
  >;
  type Proven<Count extends number> = [ValuesOf<Nest<Count>>] extends [never]
    ? 'lost'
    : 'kept';

  it('names are proven at every depth', () => {
    expectTypeOf<ProvidedServiceNames<Nest<0>>>().toEqualTypeOf<'Deep'>();
    expectTypeOf<ProvidedServiceNames<Nest<5>>>().toEqualTypeOf<'Deep'>();
    expectTypeOf<ProvidedServiceNames<Nest<9>>>().toEqualTypeOf<'Deep'>();
  });

  it('values are read while the provider sits in at most seven lists', () => {
    expectTypeOf<Proven<0>>().toEqualTypeOf<'kept'>();
    expectTypeOf<Proven<6>>().toEqualTypeOf<'kept'>();
  });

  // Fail closed: a value the proof no longer reads can only strip fewer
  // missing services, so the check refuses more, never less.
  it('values deeper than that are dropped, without a depth error', () => {
    expectTypeOf<Proven<7>>().toEqualTypeOf<'lost'>();
    expectTypeOf<Proven<9>>().toEqualTypeOf<'lost'>();
  });
});
