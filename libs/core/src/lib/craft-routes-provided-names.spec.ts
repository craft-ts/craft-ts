import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  type ComponentDepsCarrier,
  type GetServiceDependencies,
  type Provider,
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
/** A provider no Craft service stands behind. */
const unbranded: Provider = { provide: {}, useValue: true };

const { leafRoutes } = craftRoutes('leaf', [
  { path: 'leaf', loadComponent: load, ...needsAll },
]);

const { providedNamesRoutes } = craftRoutes('providedNames', [
  { path: 'none', loadComponent: load, ...needsAll },
  {
    path: 'one',
    loadComponent: load,
    ...needsAll,
    providers: [provideCounter()],
  },
  {
    path: 'nested',
    loadComponent: load,
    ...needsAll,
    providers: [[provideCounter()], providePermissions()],
  },
  {
    path: 'mixed',
    loadComponent: load,
    ...needsAll,
    providers: [provideCounter(), unbranded, provideCraftRouter([])],
  },
  {
    path: 'unbranded',
    loadComponent: load,
    ...needsAll,
    providers: [unbranded],
  },
  craftRoute('callback', { loadComponent: load, ...needsAll }).withProviders(
    () => [provideCounter(), providePermissions()],
  ),
  {
    path: 'parent',
    providers: [provideCounter()],
    loadChildren: async () => leafRoutes,
  },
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

  it('builds the collection', () => {
    expect(providedNamesRoutes.name).toBe('providedNames');
    for (const service of [Counter, Permissions, Audit]) {
      expect(typeof service).toBe('function');
    }
  });
});
