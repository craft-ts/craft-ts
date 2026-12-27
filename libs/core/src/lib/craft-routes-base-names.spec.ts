import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  abstract,
  craftRoute,
  craftRoutes,
  craftService,
  type ComponentDepsCarrier,
  type GetServiceDependencies,
  type ValidateCascadeRoutesFile,
} from '../index';

// A route offers `<Param>Params` helpers to its `.withProviders(...)` callback;
// what that callback yields under those names is satisfied by the route. A
// *component* needing a service that merely shares such a name is not: nothing
// provides it unless `.withProviders(...)` binds it, so the route is still
// missing it.

const { UserIdParams, provideUserIdParams } = craftService(
  { name: 'UserIdParams', providedIn: 'abstract' },
  abstract<string>(),
);

const needsUserIdParams = {} as ComponentDepsCarrier<{
  deps: Record<never, never>;
  provided: Record<never, never>;
  publicProperties: Record<never, never>;
  missingProvider: {
    UserIdParams: GetServiceDependencies<typeof UserIdParams>;
  };
}>;
const load = async () => null as never;

const { baseNamesRoutes } = craftRoutes('baseNames', [
  craftRoute('users/:userId', { loadComponent: load, ...needsUserIdParams }),
  craftRoute('accounts/:userId', {
    loadComponent: load,
    ...needsUserIdParams,
  }).withProviders(({ UserIdParams: RouteUserIdParams }) => [
    provideUserIdParams(function* () {
      return (yield* RouteUserIdParams())();
    }),
  ]),
]);

type MetaData = (typeof baseNamesRoutes.META_DATA)[number];

type StillMissing<Path extends MetaData['path']> =
  Extract<MetaData, { path: Path }> extends infer Entry
    ? Entry extends { missingProvider: infer Missing }
      ? keyof Missing
      : never
    : never;

describe('a service that only shares its name with a route helper', () => {
  it('leaves the routes themselves compiled as written', () => {
    expect(baseNamesRoutes.toRoutes().map((route) => route.path)).toEqual([
      'users/:userId',
      'accounts/:userId',
    ]);
    expect(typeof UserIdParams).toBe('function');
  });

  it('is still missing when nothing provides it', () => {
    expectTypeOf<
      StillMissing<'users/:userId'>
    >().toEqualTypeOf<'UserIdParams'>();
  });

  it('is provided once `.withProviders(...)` binds it', () => {
    expectTypeOf<StillMissing<'accounts/:userId'>>().toEqualTypeOf<never>();
  });

  it('keeps the proof of a route file red until it is bound', () => {
    type Proof = ValidateCascadeRoutesFile<
      never,
      never,
      typeof baseNamesRoutes
    >;
    expectTypeOf<Proof>().toEqualTypeOf<
      ['Missing provider for the UserIdParams service in path: "users/:userId"']
    >();
  });
});
