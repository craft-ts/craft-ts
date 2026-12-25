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
  withProviders,
} from '../index';
import type {
  BrandedServiceProvider,
  CraftSettledCodesOf,
  ExtractServiceHelperDependencies,
  ExtractServiceHelperDependencyMap,
  GetServiceOutput,
  MissingProvidersFromDepsMap,
  Provider,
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

/** Type-only: a schema is never run here, the rows below are never called. */
const schema = <Input, Output>() =>
  ({}) as unknown as TestSchema<Input, Output>;

const userSchema = schema<unknown, User>();
const idSchema = schema<unknown, string>();
/** What the loader returns, and what the schema turns it into. */
const parsedUserSchema = schema<User, User & { parsed: true }>();
const argSchema = schema<{ raw: string }, { id: string }>();

const { Session, provideSession } = craftService(
  { name: 'Session', providedIn: 'toProvide' },
  function* () {
    yield* state('token', '');
  },
);
const { Clock } = craftService(
  { name: 'Clock', providedIn: 'toProvide' },
  function* () {
    yield* state('now', 0);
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
type CarriesBothChannels<Service, Codes = 'NOT_AUTHENTICATED'> = [
  Equal<RequirementsOf<Service>, 'Session'>,
  Equal<ExceptionCodesOf<Service>, Codes>,
] extends [true, true]
  ? true
  : {
      requirements: RequirementsOf<Service>;
      exceptions: ExceptionCodesOf<Service>;
    };

/** The same, for a form with a schema: the schema adds its own code. */
type CarriesSchemaChannels<Service> = CarriesBothChannels<
  Service,
  'NOT_AUTHENTICATED' | 'SCHEMA_VALIDATION_ERROR'
>;

/** What the owner's `resource` member reads as its value. */
type ValueOf<Service> =
  GetServiceOutput<Service> extends {
    resource: { value: (...args: never[]) => infer Value };
  }
    ? Value
    : 'the resource has no value member';

/**
 * A schema form: both channels, and the value the loader's result becomes —
 * not the generator the loader is.
 */
type CarriesBothChannelsAndValue<Service, Value> = [
  CarriesSchemaChannels<Service>,
  Equal<ValueOf<Service>, Value | undefined>,
] extends [true, true]
  ? true
  : {
      channels: CarriesSchemaChannels<Service>;
      value: ValueOf<Service>;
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
      CarriesSchemaChannels<typeof LoaderSchemaMethod>
    >;
    type _LoaderSchemaParams = Expect<
      CarriesSchemaChannels<typeof LoaderSchemaParams>
    >;
    type _ParamsSchemaParams = Expect<
      CarriesSchemaChannels<typeof ParamsSchemaParams>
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
      CarriesSchemaChannels<typeof LoaderSchemaMethod>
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
      CarriesSchemaChannels<typeof LoaderSchemaMethod>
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

describe('resource primitives: schema stages with a generator loader', () => {
  it('query', () => {
    const { MethodSchema } = craftService(
      { name: 'MethodSchema', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          methodSchema: argSchema,
          method: (arg) => arg.id,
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
          loaderSchema: parsedUserSchema,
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
        yield* query('resource', {
          loaderSchema: parsedUserSchema,
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { AllSchemas } = craftService(
      { name: 'AllSchemas', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          methodSchema: argSchema,
          paramsSchema: idSchema,
          loaderSchema: parsedUserSchema,
          method: (arg) => arg.id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    // The same stage with a loader that returns a promise still reaches the
    // overload written for it.
    const { MethodSchemaPromise } = craftService(
      { name: 'MethodSchemaPromise', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          methodSchema: argSchema,
          method: (arg) => arg.id,
          loader: async ({ params }) => ({ id: params, name: 'Ada' }),
        });
      },
    );

    type _MethodSchema = Expect<
      CarriesBothChannelsAndValue<typeof MethodSchema, User>
    >;
    type _LoaderSchemaParams = Expect<
      CarriesBothChannelsAndValue<
        typeof LoaderSchemaParams,
        User & { parsed: true }
      >
    >;
    type _LoaderSchemaMethod = Expect<
      CarriesBothChannelsAndValue<
        typeof LoaderSchemaMethod,
        User & { parsed: true }
      >
    >;
    type _AllSchemas = Expect<
      CarriesBothChannelsAndValue<typeof AllSchemas, User & { parsed: true }>
    >;
    type _MethodSchemaPromise = Expect<
      Equal<ValueOf<typeof MethodSchemaPromise>, User | undefined>
    >;

    expectServices(
      MethodSchema,
      LoaderSchemaParams,
      LoaderSchemaMethod,
      AllSchemas,
      MethodSchemaPromise,
    );
  });

  it('mutation', () => {
    const { MethodSchema } = craftService(
      { name: 'MethodSchema', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          methodSchema: argSchema,
          method: (arg) => arg.id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { ParamsSchema } = craftService(
      { name: 'ParamsSchema', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          paramsSchema: idSchema,
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { LoaderSchemaParams } = craftService(
      { name: 'LoaderSchemaParams', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          loaderSchema: parsedUserSchema,
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { AllSchemas } = craftService(
      { name: 'AllSchemas', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          methodSchema: argSchema,
          paramsSchema: idSchema,
          loaderSchema: parsedUserSchema,
          method: (arg) => arg.id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );

    type _MethodSchema = Expect<
      CarriesBothChannelsAndValue<typeof MethodSchema, User>
    >;
    type _ParamsSchema = Expect<
      CarriesBothChannelsAndValue<typeof ParamsSchema, User>
    >;
    type _LoaderSchemaParams = Expect<
      CarriesBothChannelsAndValue<
        typeof LoaderSchemaParams,
        User & { parsed: true }
      >
    >;
    type _AllSchemas = Expect<
      CarriesBothChannelsAndValue<typeof AllSchemas, User & { parsed: true }>
    >;

    expectServices(MethodSchema, ParamsSchema, LoaderSchemaParams, AllSchemas);
  });

  it('asyncProcess', () => {
    const { MethodSchema } = craftService(
      { name: 'MethodSchema', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          methodSchema: argSchema,
          method: (arg) => arg.id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { ParamsSchema } = craftService(
      { name: 'ParamsSchema', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          paramsSchema: idSchema,
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { LoaderSchemaParams } = craftService(
      { name: 'LoaderSchemaParams', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          loaderSchema: parsedUserSchema,
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { AllSchemas } = craftService(
      { name: 'AllSchemas', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          methodSchema: argSchema,
          paramsSchema: idSchema,
          loaderSchema: parsedUserSchema,
          method: (arg) => arg.id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );

    type _MethodSchema = Expect<
      CarriesBothChannelsAndValue<typeof MethodSchema, User>
    >;
    type _ParamsSchema = Expect<
      CarriesBothChannelsAndValue<typeof ParamsSchema, User>
    >;
    type _LoaderSchemaParams = Expect<
      CarriesBothChannelsAndValue<
        typeof LoaderSchemaParams,
        User & { parsed: true }
      >
    >;
    type _AllSchemas = Expect<
      CarriesBothChannelsAndValue<typeof AllSchemas, User & { parsed: true }>
    >;

    expectServices(MethodSchema, ParamsSchema, LoaderSchemaParams, AllSchemas);
  });
});

describe('query: an identifier with a generator loader', () => {
  it('stays a query by identifier, with both channels', () => {
    const { ByIdParams } = craftService(
      { name: 'ByIdParams', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          identifier: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );
    const { ByIdMethod } = craftService(
      { name: 'ByIdMethod', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          method: (id: string) => id,
          identifier: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadUser(params);
          },
        });
      },
    );

    /** The codes of the resource `selectOrCreate` hands back for one id. */
    type CodesById<Service> =
      GetServiceOutput<Service> extends {
        resource: {
          selectOrCreate: (id: string) => { settledValue: infer Settled };
        };
      }
        ? CraftSettledCodesOf<Settled>
        : 'the resource is not a query by identifier';

    type _ByIdParams = Expect<CarriesRequirement<typeof ByIdParams>>;
    type _ByIdParamsCodes = Expect<
      Equal<CodesById<typeof ByIdParams>, 'NOT_AUTHENTICATED'>
    >;
    type _ByIdMethod = Expect<CarriesRequirement<typeof ByIdMethod>>;
    type _ByIdMethodCodes = Expect<
      Equal<CodesById<typeof ByIdMethod>, 'NOT_AUTHENTICATED'>
    >;

    expectServices(ByIdParams, ByIdMethod);
  });
});

describe('resource primitives: an exception a generator loader returns itself', () => {
  it('is on the resource, like one a delegated program advertises', () => {
    const { Params } = craftService(
      { name: 'Params', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params, name: 'Ada' } satisfies User;
          },
        });
      },
    );
    const { Method } = craftService(
      { name: 'Method', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params, name: 'Ada' } satisfies User;
          },
        });
      },
    );
    // Returned and advertised: both are on the query.
    const { Both } = craftService(
      { name: 'Both', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return yield* loadUser(params);
          },
        });
      },
    );

    const { Mutation } = craftService(
      { name: 'Mutation', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params, name: 'Ada' } satisfies User;
          },
        });
      },
    );
    const { AsyncProcess } = craftService(
      { name: 'AsyncProcess', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            if (!params) return craftException({ _tag: 'EMPTY_ID' });
            return { id: params, name: 'Ada' } satisfies User;
          },
        });
      },
    );

    type _Mutation = Expect<
      Equal<ExceptionCodesOf<typeof Mutation>, 'EMPTY_ID'>
    >;
    type _MutationValue = Expect<
      Equal<ValueOf<typeof Mutation>, User | undefined>
    >;
    type _AsyncProcess = Expect<
      Equal<ExceptionCodesOf<typeof AsyncProcess>, 'EMPTY_ID'>
    >;
    type _Params = Expect<Equal<ExceptionCodesOf<typeof Params>, 'EMPTY_ID'>>;
    type _ParamsValue = Expect<Equal<ValueOf<typeof Params>, User | undefined>>;
    type _Method = Expect<Equal<ExceptionCodesOf<typeof Method>, 'EMPTY_ID'>>;
    type _Both = Expect<
      Equal<ExceptionCodesOf<typeof Both>, 'EMPTY_ID' | 'NOT_AUTHENTICATED'>
    >;

    expectServices(Params, Method, Both, Mutation, AsyncProcess);
  });
});

describe('resource primitives: the providers of the primitive itself', () => {
  /** Needs `Session` and `Clock`. */
  const loadStamped = craftGen(function* (id: string) {
    const session = yield* Session();
    const clock = yield* Clock();
    return { id, token: session.token(), at: clock.now() };
  });
  /** `provideSession()`, its name lost to an annotation. */
  const widened: BrandedServiceProvider = provideSession();
  /** A provider no Craft service stands behind. */
  const unbranded: Provider = { provide: {}, useValue: true };

  it('take off the owner what they provide, and nothing else', () => {
    const { QueryParams } = craftService(
      { name: 'QueryParams', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [provideSession()]));
      },
    );
    const { QueryMethod } = craftService(
      { name: 'QueryMethod', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [provideSession()]));
      },
    );
    const { QueryGeneratorParams } = craftService(
      { name: 'QueryGeneratorParams', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: function* () {
            const session = yield* Session();
            yield* Clock();
            return session.token();
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        }).pipe(withProviders(() => [provideSession()]));
      },
    );
    const { Mutation } = craftService(
      { name: 'Mutation', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [provideSession()]));
      },
    );
    const { AsyncProcess } = craftService(
      { name: 'AsyncProcess', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [provideSession()]));
      },
    );

    type _QueryParams = Expect<
      Equal<RequirementsOf<typeof QueryParams>, 'Clock'>
    >;
    type _QueryMethod = Expect<
      Equal<RequirementsOf<typeof QueryMethod>, 'Clock'>
    >;
    type _QueryGeneratorParams = Expect<
      Equal<RequirementsOf<typeof QueryGeneratorParams>, 'Clock'>
    >;
    type _Mutation = Expect<Equal<RequirementsOf<typeof Mutation>, 'Clock'>>;
    type _AsyncProcess = Expect<
      Equal<RequirementsOf<typeof AsyncProcess>, 'Clock'>
    >;

    expectServices(
      QueryParams,
      QueryMethod,
      QueryGeneratorParams,
      Mutation,
      AsyncProcess,
    );
  });

  it('prove nothing when their name is unknown', () => {
    // Read as a name, `string` would stand for every service: the owner would
    // be left with no requirement at all.
    const { QueryWidened } = craftService(
      { name: 'QueryWidened', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [widened]));
      },
    );
    const { QueryUnbranded } = craftService(
      { name: 'QueryUnbranded', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          method: function* (id: string) {
            yield* Session();
            return id;
          },
          loader: async ({ params }) => ({ id: params }),
        }).pipe(withProviders(() => [unbranded]));
      },
    );
    const { MutationUnbranded } = craftService(
      { name: 'MutationUnbranded', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [unbranded]));
      },
    );
    const { AsyncProcessWidened } = craftService(
      { name: 'AsyncProcessWidened', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          method: (id: string) => id,
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [widened]));
      },
    );
    // A known name beside an unknown one still counts.
    const { QueryMixed } = craftService(
      { name: 'QueryMixed', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: () => '1',
          loader: function* ({ params }) {
            return yield* loadStamped(params);
          },
        }).pipe(withProviders(() => [unbranded, provideSession()]));
      },
    );

    type _QueryWidened = Expect<
      Equal<RequirementsOf<typeof QueryWidened>, 'Session' | 'Clock'>
    >;
    type _QueryUnbranded = Expect<
      Equal<RequirementsOf<typeof QueryUnbranded>, 'Session'>
    >;
    type _MutationUnbranded = Expect<
      Equal<RequirementsOf<typeof MutationUnbranded>, 'Session' | 'Clock'>
    >;
    type _AsyncProcessWidened = Expect<
      Equal<RequirementsOf<typeof AsyncProcessWidened>, 'Session' | 'Clock'>
    >;
    type _QueryMixed = Expect<
      Equal<RequirementsOf<typeof QueryMixed>, 'Clock'>
    >;

    expectServices(
      QueryWidened,
      QueryUnbranded,
      MutationUnbranded,
      AsyncProcessWidened,
      QueryMixed,
    );
  });
});

describe('resource primitives: the exception of a program params or method delegates to', () => {
  /** Fails with `NO_ID`, and needs nothing. */
  const readId = craftGen(function* (id: string) {
    if (!id) return craftException({ _tag: 'NO_ID' });
    return id;
  });

  it('is on the resource', () => {
    const { QueryParams } = craftService(
      { name: 'QueryParams', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: function* () {
            return yield* readId('1');
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        });
      },
    );
    const { QueryParamsAsyncLoader } = craftService(
      { name: 'QueryParamsAsyncLoader', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          params: function* () {
            return yield* readId('1');
          },
          loader: async ({ params }) => ({ id: params }),
        });
      },
    );
    const { QueryMethod } = craftService(
      { name: 'QueryMethod', providedIn: 'toProvide' },
      function* () {
        yield* query('resource', {
          method: function* (id: string) {
            return yield* readId(id);
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        });
      },
    );
    const { Mutation } = craftService(
      { name: 'Mutation', providedIn: 'toProvide' },
      function* () {
        yield* mutation('resource', {
          method: function* (id: string) {
            return yield* readId(id);
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        });
      },
    );
    const { AsyncProcess } = craftService(
      { name: 'AsyncProcess', providedIn: 'toProvide' },
      function* () {
        yield* asyncProcess('resource', {
          method: function* (id: string) {
            return yield* readId(id);
          },
          loader: function* ({ params }) {
            return { id: params };
          },
        });
      },
    );

    type _QueryParams = Expect<
      Equal<ExceptionCodesOf<typeof QueryParams>, 'NO_ID'>
    >;
    type _QueryParamsAsyncLoader = Expect<
      Equal<ExceptionCodesOf<typeof QueryParamsAsyncLoader>, 'NO_ID'>
    >;
    type _QueryMethod = Expect<
      Equal<ExceptionCodesOf<typeof QueryMethod>, 'NO_ID'>
    >;
    type _Mutation = Expect<Equal<ExceptionCodesOf<typeof Mutation>, 'NO_ID'>>;
    type _AsyncProcess = Expect<
      Equal<ExceptionCodesOf<typeof AsyncProcess>, 'NO_ID'>
    >;

    expectServices(
      QueryParams,
      QueryParamsAsyncLoader,
      QueryMethod,
      Mutation,
      AsyncProcess,
    );
  });
});
