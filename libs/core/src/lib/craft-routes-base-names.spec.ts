import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  abstract,
  craftRoute,
  craftRoutes,
  craftService,
  queryParams,
  type ComponentDepsCarrier,
  type GetServiceDependencies,
  type ValidateCascadeRoutesFile,
} from '../index';

// A route offers `QueryParams` and `<Param>Params` helpers to its
// `.withProviders(...)` callback; what that callback yields under those names
// is satisfied by the route. A *component* needing a service that merely
// shares such a name is not: nothing provides it unless `.withProviders(...)`
// binds it, so the route is still missing it.

const contactsQueryParams = function* () {
  return yield* queryParams('contacts', {
    state: {
      page: {
        fallbackValue: 1,
        codec: {
          decode: (raw: string) => Number(raw),
          encode: (page: number) => String(page),
        },
      },
    },
  });
};
type ContactsQueryParamsRef =
  ReturnType<typeof contactsQueryParams> extends Generator<
    infer _Yielded,
    infer Ref,
    infer _Next
  >
    ? Ref
    : never;

const { ContactsQueryParams, provideContactsQueryParams } = craftService(
  { name: 'ContactsQueryParams', providedIn: 'abstract' },
  abstract<ContactsQueryParamsRef>(),
);
const { UserIdParams } = craftService(
  { name: 'UserIdParams', providedIn: 'abstract' },
  abstract<string>(),
);

const needs = <Missing extends object>() =>
  ({}) as ComponentDepsCarrier<{
    deps: Record<never, never>;
    provided: Record<never, never>;
    publicProperties: Record<never, never>;
    missingProvider: Missing;
  }>;
const needsContactsQueryParams = needs<{
  ContactsQueryParams: GetServiceDependencies<typeof ContactsQueryParams>;
}>();
const needsUserIdParams = needs<{
  UserIdParams: GetServiceDependencies<typeof UserIdParams>;
}>();
const load = async () => null as never;

const { baseNamesRoutes } = craftRoutes('baseNames', [
  craftRoute('contacts', {
    loadComponent: load,
    ...needsContactsQueryParams,
    queryParams: contactsQueryParams,
  }),
  craftRoute('bound', {
    loadComponent: load,
    ...needsContactsQueryParams,
    queryParams: contactsQueryParams,
  }).withProviders(({ QueryParams }) => [
    provideContactsQueryParams(function* () {
      return yield* QueryParams();
    }),
  ]),
  craftRoute('users/:userId', { loadComponent: load, ...needsUserIdParams }),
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
      'contacts',
      'bound',
      'users/:userId',
    ]);
    expect(
      [ContactsQueryParams, UserIdParams].map((service) => typeof service),
    ).toEqual(['function', 'function']);
  });

  it('is still missing when nothing provides it: query params', () => {
    expectTypeOf<
      StillMissing<'contacts'>
    >().toEqualTypeOf<'ContactsQueryParams'>();
  });

  it('is still missing when nothing provides it: path param', () => {
    expectTypeOf<
      StillMissing<'users/:userId'>
    >().toEqualTypeOf<'UserIdParams'>();
  });

  it('is provided once `.withProviders(...)` binds it', () => {
    expectTypeOf<StillMissing<'bound'>>().toEqualTypeOf<never>();
  });

  it('keeps the proof of a route file red until it is bound', () => {
    type Proof = ValidateCascadeRoutesFile<
      never,
      never,
      typeof baseNamesRoutes
    >;
    expectTypeOf<Proof>().toEqualTypeOf<
      [
        'The ContactsQueryParams service is not provided in path: "contacts"',
        'The UserIdParams service is not provided in path: "users/:userId"',
      ]
    >();
  });
});
