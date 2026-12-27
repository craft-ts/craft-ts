import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  type ComponentDepsCarrier,
  type GetServiceDependencies,
  type BrandedServiceProvider,
  type CanRun,
  type Provider,
  type ValidateCascadeRoutesFile,
} from '../index';

// A route that provides a service takes it off the providers its component is
// still missing, and off nothing else. `META_DATA` is where that is read.
//
// The names a route provides used to resolve to `any` as soon as its providers
// held one branded provider: the map of missing providers then turned into
// `{ [x: string]: any }` for the route and for every child below it.

const { Counter, provideCounter } = craftService(
  { name: 'Counter', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('count', 1);
  },
);
const { Permissions, providePermissions } = craftService(
  { name: 'Permissions', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('allow', true);
  },
);
const { Audit } = craftService(
  { name: 'Audit', providedIn: 'toProvide' },
  function* () {
    yield* craftExpose('log', true);
  },
);

/** A component that needs the three services and provides none. */
const needsAll = {} as ComponentDepsCarrier<{
  deps: Record<never, never>;
  provided: Record<never, never>;
  publicProperties: Record<never, never>;
  missingProvider: {
    Counter: GetServiceDependencies<typeof Counter>;
    Permissions: GetServiceDependencies<typeof Permissions>;
    Audit: GetServiceDependencies<typeof Audit>;
  };
}>;
const load = async () => null as never;
/** `provideCounter()`, its name lost to an annotation. */
const widened: BrandedServiceProvider = provideCounter();
/** A provider no Craft service stands behind. */
const unbranded: Provider = { provide: {}, useValue: true };

const { leafRoutes } = craftRoutes('leaf', [
  { path: 'leaf', loadComponent: load, ...needsAll },
]);

const { providedNamesRoutes } = craftRoutes('providedNames', [
  { path: 'none', loadComponent: load, ...needsAll },
  craftRoute('one', { loadComponent: load, ...needsAll }).withProviders(() => [
    provideCounter(),
  ]),
  craftRoute('nested', { loadComponent: load, ...needsAll }).withProviders(
    () => [[provideCounter()], providePermissions()],
  ),
  craftRoute('mixed', { loadComponent: load, ...needsAll }).withProviders(
    () => [provideCounter(), unbranded, provideCraftRouter([])],
  ),
  craftRoute('unbranded', {
    loadComponent: load,
    ...needsAll,
  }).withProviders(() => [unbranded]),
  craftRoute('callback', { loadComponent: load, ...needsAll }).withProviders(
    () => [provideCounter(), providePermissions()],
  ),
  craftRoute('widened', { loadComponent: load, ...needsAll }).withProviders(
    () => [widened],
  ),
  craftRoute('parent', {
    loadChildren: async () => leafRoutes,
  }).withProviders(() => [provideCounter()]),
]);

type MetaData = (typeof providedNamesRoutes.META_DATA)[number];

/** The names of the providers the route at `Path` is still missing. */
type StillMissing<Path extends MetaData['path']> =
  Extract<MetaData, { path: Path }> extends infer Entry
    ? Entry extends { missingProvider: infer Missing }
      ? keyof Missing
      : never
    : never;

describe('the providers a route is still missing', () => {
  it('keeps every requirement of a route that provides nothing', () => {
    expectTypeOf<StillMissing<'none'>>().toEqualTypeOf<
      'Counter' | 'Permissions' | 'Audit'
    >();
  });

  it('takes off the services of its `providers`, and only those', () => {
    expectTypeOf<StillMissing<'one'>>().toEqualTypeOf<
      'Permissions' | 'Audit'
    >();
  });

  it('reads the providers of a nested array', () => {
    expectTypeOf<StillMissing<'nested'>>().toEqualTypeOf<'Audit'>();
  });

  it('ignores the providers that name no Craft service', () => {
    expectTypeOf<StillMissing<'mixed'>>().toEqualTypeOf<
      'Permissions' | 'Audit'
    >();
    expectTypeOf<StillMissing<'unbranded'>>().toEqualTypeOf<
      'Counter' | 'Permissions' | 'Audit'
    >();
  });

  it('reads the providers of `craftRoute(...).withProviders(...)`', () => {
    expectTypeOf<StillMissing<'callback'>>().toEqualTypeOf<'Audit'>();
  });

  it('hands a child only what its parent provides', () => {
    expectTypeOf<StillMissing<'parent/leaf'>>().toEqualTypeOf<
      'Permissions' | 'Audit'
    >();
  });

  it('takes nothing off for a provider whose name widened to string', () => {
    // Read as a name, `string` would stand for every service: the route would
    // be left with no missing provider at all.
    expectTypeOf<StillMissing<'widened'>>().toEqualTypeOf<
      'Counter' | 'Permissions' | 'Audit'
    >();
  });

  it('builds the collection', () => {
    expect(providedNamesRoutes.name).toBe('providedNames');
    for (const service of [Counter, Permissions, Audit]) {
      expect(typeof service).toBe('function');
    }
  });
});

describe('the DI proof of a route file', () => {
  const needsCounter = {} as ComponentDepsCarrier<{
    deps: Record<never, never>;
    provided: Record<never, never>;
    publicProperties: Record<never, never>;
    missingProvider: {
      Counter: GetServiceDependencies<typeof Counter>;
    };
  }>;

  it('accepts a route that provides what its component needs', () => {
    const { provenRoutes } = craftRoutes('proven', [
      craftRoute('page', {
        loadComponent: load,
        ...needsCounter,
      }).withProviders(() => [provideCounter()]),
    ]);

    expectTypeOf<
      CanRun<ValidateCascadeRoutesFile<never, never, typeof provenRoutes>>
    >().toEqualTypeOf<true>();
    expect(provenRoutes.name).toBe('proven');
  });

  it('refuses a route whose only provider has lost its name', () => {
    // `Permissions` is provided under a name nobody can read, and `Counter` is
    // not provided at all: the proof must not pass on either account.
    const widenedPermissions: BrandedServiceProvider = providePermissions();
    const { unprovenRoutes } = craftRoutes('unproven', [
      craftRoute('page', {
        loadComponent: load,
        ...needsCounter,
      }).withProviders(() => [widenedPermissions]),
    ]);
    type Check = ValidateCascadeRoutesFile<never, never, typeof unprovenRoutes>;

    expectTypeOf<Check>().toEqualTypeOf<
      [
        'Missing provider for the Counter service in path: "page". Fix: withProviders(() => [provideCounter()])',
      ]
    >();
    // @ts-expect-error - Counter is not provided: the route cannot run.
    type _CanRun = CanRun<Check>;
    expect(unprovenRoutes.name).toBe('unproven');
  });

  // A `craftComponent` input reads through a generator (`InputValue<T>`). The
  // route params and data must satisfy it by the value the generator returns:
  // compared with the generator itself, no route could ever provide one.
  const readsUserId = {} as ComponentDepsCarrier<{
    deps: Record<never, never>;
    provided: Record<never, never>;
    publicProperties: {
      userId: () => Generator<unknown, string, unknown>;
    };
  }>;
  const readsNumericUserId = {} as ComponentDepsCarrier<{
    deps: Record<never, never>;
    provided: Record<never, never>;
    publicProperties: {
      userId: () => Generator<unknown, number, unknown>;
    };
  }>;

  it('accepts a yieldable input that a path param of its route provides', () => {
    const { paramRoutes } = craftRoutes('param', [
      { path: 'users/:userId', loadComponent: load, ...readsUserId },
    ]);

    expectTypeOf<
      CanRun<ValidateCascadeRoutesFile<never, never, typeof paramRoutes>>
    >().toEqualTypeOf<true>();
    expect(paramRoutes.name).toBe('param');
  });

  it('accepts a yieldable input that the data of its route provides', () => {
    const { dataRoutes } = craftRoutes('data', [
      {
        path: 'users',
        loadComponent: load,
        data: { userId: 'a' },
        ...readsUserId,
      },
    ]);

    expectTypeOf<
      CanRun<ValidateCascadeRoutesFile<never, never, typeof dataRoutes>>
    >().toEqualTypeOf<true>();
    expect(dataRoutes.name).toBe('data');
  });

  it('refuses a yieldable input with no param, or a param of another type', () => {
    const { inputRoutes } = craftRoutes('input', [
      { path: 'users', loadComponent: load, ...readsUserId },
      { path: 'numbers/:userId', loadComponent: load, ...readsNumericUserId },
    ]);
    type Check = ValidateCascadeRoutesFile<never, never, typeof inputRoutes>;

    expectTypeOf<Check>().toEqualTypeOf<
      [
        'Input "userId" is not provided in path: "users"',
        'Input "userId" is not provided in path: "numbers/:userId"',
      ]
    >();
    expect(inputRoutes.name).toBe('input');
  });
});
