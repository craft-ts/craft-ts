// Conformance of the resource primitives: whatever shape the config takes, a
// generator `params`, `method` or `loader` must hand two things to the service
// that owns the primitive —
//
// - its requirements: a `toProvide` service it yields has to appear in the
//   owner's dependency contract, or the DI proof answers `true` for an app that
//   fails at runtime with a missing provider;
// - its exceptions: the codes of a program it delegates to have to appear on
//   the resource's `exception`.
//
// Each primitive wires both by hand, overload by overload. Two `query`
// overloads once passed `{}` as their dependencies and nothing noticed: the
// only spec on the subject paired the query with a `mutation` that tracked the
// same service. Every row below owns a single primitive, so a form that drops
// a channel fails on its own line.
import { describe, expect, it } from 'vitest';
import type { Equal, Expect } from 'test-type';
import {
  asyncProcess,
  craftException,
  craftGen,
  craftService,
  mutation,
  query,
  state,
} from '../index';
import type {
  ExtractServiceHelperDependencies,
  ExtractServiceHelperDependencyMap,
  GetServiceOutput,
  MissingProvidersFromDepsMap,
} from '../index';

type TestSchema<Input, Output> = {
  '~standard': {
    version: 1;
    vendor: 'test';
    types: { input: Input; output: Output };
    validate: (
      value: unknown,
    ) =>
      | { value: Output; issues?: undefined }
      | { issues: readonly { message: string }[] };
  };
};

type User = { id: string; name: string };

declare const userSchema: TestSchema<unknown, User>;
declare const idSchema: TestSchema<unknown, string>;

const { Session } = craftService(
  { name: 'Session', providedIn: 'toProvide' },
  function* () {
    yield* state('token', '');
  },
);

/** Requires `Session`, and may fail with `NOT_AUTHENTICATED`. */
const loadUser = craftGen(function* (id: string) {
  const session = yield* Session();
  if (!session.token()) return craftException({ _tag: 'NOT_AUTHENTICATED' });
  return { id, name: 'Ada' } satisfies User;
});

/** The services the owner of a primitive depends on, by name. */
type RequirementsOf<Service> =
  keyof ExtractServiceHelperDependencies<Service>['dependencies'];

/** The codes carried by the `exception` of the owner's `resource` member. */
type ExceptionCodesOf<Service> =
  GetServiceOutput<Service> extends {
    resource: { exception: (...args: never[]) => infer Exception };
  }
    ? Exclude<Exception, undefined> extends { _tag: infer Code }
      ? Code
      : never
    : 'the resource has no exception member';

/** Both channels of a form whose loader delegates to {@link loadUser}. */
type CarriesBothChannels<Service> = [
  Equal<RequirementsOf<Service>, 'Session'>,
  Equal<ExceptionCodesOf<Service>, 'NOT_AUTHENTICATED'>,
] extends [true, true]
  ? true
  : {
      requirements: RequirementsOf<Service>;
      exceptions: ExceptionCodesOf<Service>;
    };

/** The requirement alone, for a form that yields `Session` and cannot fail. */
type CarriesRequirement<Service> =
  Equal<RequirementsOf<Service>, 'Session'> extends true
    ? true
    : { requirements: RequirementsOf<Service> };

/** Every row is a type assertion; at runtime a row only has to be a service. */
function expectServices(...services: readonly unknown[]): void {
  for (const service of services) expect(typeof service).toBe('function');
}

describe('resource primitives: requirements and exceptions of generator configs', () => {
  it('query', () => {
    const { ParamsLoader } = craftService(
      { name: 'ParamsLoader', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { ParamsServiceInLoader } = craftService(
      { name: 'ParamsServiceInLoader', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            const session = yield* Session();
            return { id: params, token: session.token() };
          },
        });
      },
    );
    const { GeneratorParams } = craftService(
      { name: 'GeneratorParams', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: function* () {
            const session = yield* Session();
            return session.token();
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        });
      },
    );
    const { MethodLoader } = craftService(
      { name: 'MethodLoader', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { GeneratorMethodLoader } = craftService(
      { name: 'GeneratorMethodLoader', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          method: function* (id: string) {
            yield* Session();
            return id;
          },
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { LoaderSchemaMethod } = craftService(
      { name: 'LoaderSchemaMethod', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          loaderSchema: userSchema,
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { LoaderSchemaParams } = craftService(
      { name: 'LoaderSchemaParams', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          loaderSchema: userSchema,
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { ParamsSchemaParams } = craftService(
      { name: 'ParamsSchemaParams', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          paramsSchema: idSchema,
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );

    type _ParamsLoader = Expect<CarriesBothChannels<typeof ParamsLoader>>;
    type _ParamsServiceInLoader = Expect<
      CarriesRequirement<typeof ParamsServiceInLoader>
    >;
    type _GeneratorParams = Expect<CarriesRequirement<typeof GeneratorParams>>;
    type _MethodLoader = Expect<CarriesBothChannels<typeof MethodLoader>>;
    type _GeneratorMethodLoader = Expect<
      CarriesBothChannels<typeof GeneratorMethodLoader>
    >;
    type _LoaderSchemaMethod = Expect<
      CarriesBothChannels<typeof LoaderSchemaMethod>
    >;
    type _LoaderSchemaParams = Expect<
      CarriesBothChannels<typeof LoaderSchemaParams>
    >;
    type _ParamsSchemaParams = Expect<
      CarriesBothChannels<typeof ParamsSchemaParams>
    >;

    expectServices(
      ParamsLoader,
      ParamsServiceInLoader,
      GeneratorParams,
      MethodLoader,
      GeneratorMethodLoader,
      LoaderSchemaMethod,
      LoaderSchemaParams,
      ParamsSchemaParams,
    );
  });

  it('mutation', () => {
    const { MethodLoader } = craftService(
      { name: 'MethodLoader', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { GeneratorMethod } = craftService(
      { name: 'GeneratorMethod', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          method: function* (id: string) {
            yield* Session();
            return id;
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        });
      },
    );
    const { ParamsLoader } = craftService(
      { name: 'ParamsLoader', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { IdentifiedMethodLoader } = craftService(
      { name: 'IdentifiedMethodLoader', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          method: (id: string) => id,
          identifier: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { LoaderSchemaMethod } = craftService(
      { name: 'LoaderSchemaMethod', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          loaderSchema: userSchema,
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );

    type _MethodLoader = Expect<CarriesBothChannels<typeof MethodLoader>>;
    type _GeneratorMethod = Expect<CarriesRequirement<typeof GeneratorMethod>>;
    type _ParamsLoader = Expect<CarriesBothChannels<typeof ParamsLoader>>;
    // An identified mutation keeps its exceptions per identifier, so only the
    // requirement is read off the resource itself.
    type _IdentifiedMethodLoader = Expect<
      CarriesRequirement<typeof IdentifiedMethodLoader>
    >;
    type _LoaderSchemaMethod = Expect<
      CarriesBothChannels<typeof LoaderSchemaMethod>
    >;

    expectServices(
      MethodLoader,
      GeneratorMethod,
      ParamsLoader,
      IdentifiedMethodLoader,
      LoaderSchemaMethod,
    );
  });

  it('asyncProcess', () => {
    const { MethodLoader } = craftService(
      { name: 'MethodLoader', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { GeneratorMethod } = craftService(
      { name: 'GeneratorMethod', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          method: function* (id: string) {
            yield* Session();
            return id;
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        });
      },
    );
    const { ParamsLoader } = craftService(
      { name: 'ParamsLoader', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { LoaderSchemaMethod } = craftService(
      { name: 'LoaderSchemaMethod', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          loaderSchema: userSchema,
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );

    type _MethodLoader = Expect<CarriesBothChannels<typeof MethodLoader>>;
    type _GeneratorMethod = Expect<CarriesRequirement<typeof GeneratorMethod>>;
    type _ParamsLoader = Expect<CarriesBothChannels<typeof ParamsLoader>>;
    type _LoaderSchemaMethod = Expect<
      CarriesBothChannels<typeof LoaderSchemaMethod>
    >;

    expectServices(
      MethodLoader,
      GeneratorMethod,
      ParamsLoader,
      LoaderSchemaMethod,
    );
  });

  it('leaves a loader requirement to whoever provides the owner', () => {
    const { Users } = craftService(
      { name: 'Users', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );

    // What a component yielding `Users` still has to be given: providing
    // `Users` alone used to prove the app, with `Session` nowhere in sight.
    type Missing = keyof MissingProvidersFromDepsMap<
      ExtractServiceHelperDependencyMap<typeof Users>
    >;
    type _Missing = Expect<Equal<Missing, 'Users' | 'Session'>>;

    expectServices(Users);
  });
});
