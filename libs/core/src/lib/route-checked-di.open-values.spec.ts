import { describe, expectTypeOf, it } from 'vitest';
import { craftAppConfig } from './craft-app-config';
import { requiredAppStart } from './craft-app-config.app-start.fixture';
import {
  craftService,
  type NamedBrandedServiceProvider,
} from './craft-service';
import { craftExpose } from '../index';
import type { AppCheckedDI } from './app-checked-di';
import type { GetDeps } from './branded-component/branded-component';
import type { GetServiceDependencies } from './craft-service';
import type {
  AppProvidedDependencyValuesOf,
  AppProvidedServiceNamesOf,
  ValidateCascadeRoutesFile,
} from './route-checked-di';
import { withProviders } from './with-providers';

// A provided value with an open output (`{}`, `object`, `Record<…>`, a weak
// type, the metadata of a service) must not discharge a service nobody
// provides: a service with only its metadata is discharged by its name alone.

const { Target } = craftService(
  { name: 'Target', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('onlyTarget', () => 'target');
  },
);

type Meta = {
  providedIn: 'toProvide';
  dependencies: {};
  browserBoundary: false;
  appStart: false;
};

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

type Refused = [
  'Missing provider for the Target service in path: "page". Fix: withProviders(() => [provideTarget()])',
];
type WithOutput<Output> = NamedBrandedServiceProvider<
  'Open',
  'toProvide',
  Output
>;

declare const provideOpen: <Output>() => WithOutput<Output>;

describe('a provided value with an open output', () => {
  // Types only: the config is never built.
  const config = <Output>() =>
    craftAppConfig({ appStart: requiredAppStart }).pipe(
      withProviders(() => [provideOpen<Output>()]),
    );
  type Of<Output> = ReturnType<typeof config<Output>>;
  type Proof<Output> = ValidateCascadeRoutesFile<
    AppProvidedServiceNamesOf<Of<Output>>,
    AppProvidedDependencyValuesOf<Of<Output>>,
    Routes<{ Target: GetServiceDependencies<typeof Target> }>
  >;

  it('discharges nothing: the six open forms', () => {
    expectTypeOf<Proof<{}>>().toEqualTypeOf<Refused>();
    expectTypeOf<Proof<object>>().toEqualTypeOf<Refused>();
    expectTypeOf<Proof<Record<string, unknown>>>().toEqualTypeOf<Refused>();
    expectTypeOf<Proof<Record<string, any>>>().toEqualTypeOf<Refused>();
    expectTypeOf<Proof<{ providedIn?: string }>>().toEqualTypeOf<Refused>();
    expectTypeOf<Proof<Meta>>().toEqualTypeOf<Refused>();
  });

  it('still refuses with a typed output', () => {
    expectTypeOf<Proof<{ method(): void }>>().toEqualTypeOf<Refused>();
  });
});

describe('AppCheckedDI with a provided value that has an open output', () => {
  // The application component is the one entry AppCheckedDI discharges.
  type AppComponent = GetDeps<{
    deps: {};
    provided: {};
    missingProvider: { Target: GetServiceDependencies<typeof Target> };
    publicProperties: {};
  }>;
  type AppRoutes<Values, Names extends string = never> = readonly [] & {
    readonly __craftAppProvidedServiceNames__?: Names;
    readonly __craftAppProvidedDependencyValues__?: Values;
  };
  type AppRefused = ['Missing provider for the Target service in AppComponent'];
  type Check<Values, Names extends string = never> = AppCheckedDI<
    AppComponent,
    AppRoutes<Values, Names>
  >;

  it('discharges nothing: the six open forms', () => {
    expectTypeOf<Check<{}>>().toEqualTypeOf<AppRefused>();
    expectTypeOf<Check<object>>().toEqualTypeOf<AppRefused>();
    expectTypeOf<Check<Record<string, unknown>>>().toEqualTypeOf<AppRefused>();
    expectTypeOf<Check<Record<string, any>>>().toEqualTypeOf<AppRefused>();
    expectTypeOf<Check<{ providedIn?: string }>>().toEqualTypeOf<AppRefused>();
    expectTypeOf<Check<Meta>>().toEqualTypeOf<AppRefused>();
  });

  it('is discharged by the name of the service', () => {
    expectTypeOf<Check<{}, 'Target'>>().toEqualTypeOf<true>();
  });

  it('refuses a service when the application provides no name', () => {
    expectTypeOf<Check<never, never>>().toEqualTypeOf<AppRefused>();
    expectTypeOf<Check<{}, 'Other'>>().toEqualTypeOf<AppRefused>();
  });
});
