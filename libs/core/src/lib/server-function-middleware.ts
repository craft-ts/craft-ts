import { isPromiseAwaitRequest } from './craft-generator-runtime';
import { isCraftException } from './craft-exception';
import { isCraftGenShortCircuit } from './craft-gen';
import {
  assertMiddlewareId,
  flattenMiddlewareGraph,
  type CraftMiddlewareResult,
  type MergeOptionalSchemaOutputs,
  type MergeSchemaInputs,
  type MergeSchemaOutputs,
  type MiddlewareContext,
  type OverwriteContext,
} from './middleware-schema-shared';
import type {
  AnyCraftClientMiddleware,
  ClientMiddlewareContextOf,
  ClientMiddlewareProvidesOf,
  ClientMiddlewareRunContext,
  CraftClientMiddleware,
} from './client-function-middleware';
import { createClientMiddlewareYieldable } from './client-function-middleware';
import type { CraftSchema } from './schema-validation';
import type { ServerFunctionDependency } from './client-di-requirement';

export {
  assertMiddlewareId,
  type CraftMiddlewareResult,
  type MergeOptionalSchemaOutputs,
  type MergeSchemaInputs,
  type MergeSchemaOutputs,
  type MiddlewareContext,
  type OverwriteContext,
};

export type MiddlewareSchemasOf<Middleware> =
  Middleware extends CraftMiddleware<
    any,
    infer Schemas,
    any,
    any,
    any,
    any,
    any
  >
    ? Schemas
    : readonly [];

export type MiddlewareSchemasOfAll<
  Middlewares extends readonly AnyCraftMiddleware[],
> = Middlewares extends readonly [
  infer Head extends AnyCraftMiddleware,
  ...infer Tail extends readonly AnyCraftMiddleware[],
]
  ? readonly [...MiddlewareSchemasOf<Head>, ...MiddlewareSchemasOfAll<Tail>]
  : readonly [];

export type MiddlewareClientContextsOf<Middleware> =
  Middleware extends CraftMiddleware<
    any,
    any,
    any,
    any,
    any,
    infer ClientSchemas,
    any
  >
    ? ClientSchemas
    : readonly [];

export type MiddlewareClientContextsOfAll<
  Middlewares extends readonly AnyCraftMiddleware[],
> = Middlewares extends readonly [
  infer Head extends AnyCraftMiddleware,
  ...infer Tail extends readonly AnyCraftMiddleware[],
]
  ? readonly [
      ...MiddlewareClientContextsOf<Head>,
      ...MiddlewareClientContextsOfAll<Tail>,
    ]
  : readonly [];

export type MiddlewareContextOf<Middleware> =
  Middleware extends CraftMiddleware<
    any,
    any,
    any,
    infer Context,
    any,
    any,
    any
  >
    ? Context
    : never;

export type MiddlewareValueOf<Middleware> =
  Middleware extends CraftMiddleware<any, any, infer Value, any, any, any, any>
    ? Value
    : never;

export type MiddlewareErrorOf<Middleware> =
  Middleware extends CraftMiddleware<any, any, any, any, infer Error, any, any>
    ? Error
    : Middleware extends { readonly __error?: infer Error }
      ? NonNullable<Error>
      : never;

export type MiddlewareRequirementsOf<Middleware> =
  Middleware extends CraftMiddleware<
    any,
    any,
    any,
    any,
    any,
    any,
    infer Requirements
  >
    ? Requirements
    : never;

export type MergedMiddlewareContext<
  Middlewares extends readonly AnyCraftMiddleware[],
> = Middlewares extends readonly [
  infer Head extends AnyCraftMiddleware,
  ...infer Tail extends readonly AnyCraftMiddleware[],
]
  ? OverwriteContext<MiddlewareContextOf<Head>, MergedMiddlewareContext<Tail>>
  : Record<never, never>;

export type MergedMiddlewareError<
  Middlewares extends readonly AnyCraftMiddleware[],
> = MiddlewareErrorOf<Middlewares[number]>;

export type MergedMiddlewareRequirements<
  Middlewares extends readonly AnyCraftMiddleware[],
> = MiddlewareRequirementsOf<Middlewares[number]>;

export type MiddlewareRunContext<
  Schemas extends readonly CraftSchema[],
  ContextIn extends MiddlewareContext,
> = {
  readonly input: MergeSchemaOutputs<Schemas>;
  readonly context: ContextIn;
  readonly requestContext: Record<string, unknown>;
  readonly resolve: <Value>(
    dependency: ServerFunctionDependency<Value>,
  ) => Value;
};

type ServerMiddlewareProgram<Value, ContextOut extends MiddlewareContext> =
  | Value
  | CraftMiddlewareResult<Value, ContextOut>
  | Promise<Value | CraftMiddlewareResult<Value, ContextOut>>
  | Generator<
      unknown,
      Value | CraftMiddlewareResult<Value, ContextOut>,
      unknown
    >;

type AwaitedMiddlewareOutput<Output> =
  Output extends PromiseLike<infer Value>
    ? AwaitedMiddlewareOutput<Value>
    : Output extends Generator<infer _Yielded, infer Value, infer _Next>
      ? AwaitedMiddlewareOutput<Value>
      : Output;
type MiddlewareSuccess<Output> =
  Exclude<
    AwaitedMiddlewareOutput<Output>,
    import('./craft-exception').AnyCraftException
  > extends { readonly value: infer Value }
    ? Value
    : Exclude<
        AwaitedMiddlewareOutput<Output>,
        import('./craft-exception').AnyCraftException
      >;
type MiddlewareContextOutput<Output> =
  AwaitedMiddlewareOutput<Output> extends {
    readonly value: unknown;
    readonly context: infer Context extends MiddlewareContext;
  }
    ? Context
    : Record<never, never>;
type MiddlewareFailure<Output> =
  Output extends PromiseLike<infer Value>
    ? MiddlewareFailure<Value>
    : Output extends Generator<infer Yielded, infer Returned, infer _Next>
      ?
          | import('./craft-gen').ExtractCraftGenExceptions<Yielded>
          | Extract<Returned, import('./craft-exception').AnyCraftException>
      : Extract<Output, import('./craft-exception').AnyCraftException>;

const MIDDLEWARE_YIELD = Symbol('craft.server-middleware-yield');
type MiddlewareYieldRequest = {
  readonly [MIDDLEWARE_YIELD]: true;
  readonly middleware: AnyCraftMiddleware;
};

export interface CraftMiddleware<
  Id extends string = string,
  Schemas extends readonly CraftSchema[] = readonly CraftSchema[],
  Value = unknown,
  ContextOut extends MiddlewareContext = MiddlewareContext,
  Error = never,
  ClientSchemas extends readonly CraftSchema[] = readonly CraftSchema[],
  Requirements = never,
> {
  readonly kind: 'server-function-middleware';
  readonly id: Id;
  readonly inputs: Schemas;
  readonly clientContexts: ClientSchemas;
  readonly dependencies: readonly AnyCraftMiddleware[];
  readonly run: (
    context: MiddlewareRunContext<Schemas, MiddlewareContext>,
  ) => ServerMiddlewareProgram<Value, ContextOut>;
  [Symbol.iterator](): {
    next(
      ...args: ReadonlyArray<any>
    ): IteratorResult<MiddlewareYieldRequest, Value>;
  };
  readonly __contextOut?: ContextOut;
  readonly __value?: Value;
  readonly __error?: Error;
  readonly __requirements?: Requirements;
}

export type PortableServerMiddleware<
  Program = unknown,
  Id extends string = string,
  Schemas extends readonly CraftSchema[] = readonly CraftSchema[],
  ContextOut extends MiddlewareContext = MiddlewareContext,
  Error = unknown,
  Requirements = unknown,
  ClientSchemas extends readonly CraftSchema[] = readonly CraftSchema[],
> = CraftMiddleware<
  Id,
  Schemas,
  unknown,
  ContextOut,
  Error,
  ClientSchemas,
  Requirements
> & { readonly __program?: Program };

export type AnyCraftMiddleware = CraftMiddleware<
  string,
  readonly CraftSchema[],
  any,
  any,
  any,
  readonly CraftSchema[],
  any
>;

export interface CraftClientContextDeclaration<
  Schema extends CraftSchema = CraftSchema,
> {
  readonly kind: 'server-function-client-context';
  readonly schema: Schema;
}

export type AnyCraftMiddlewarePipeMember =
  | AnyCraftMiddleware
  | AnyCraftClientMiddleware
  | CraftClientContextDeclaration;

export function clientContext<Schema extends CraftSchema>(
  schema: Schema,
): CraftClientContextDeclaration<Schema> {
  return Object.freeze({
    kind: 'server-function-client-context' as const,
    schema,
  });
}

type CraftMiddlewareBuilderState = {
  readonly schemas: readonly CraftSchema[];
  readonly contextIn: MiddlewareContext;
  readonly error: unknown;
  readonly requirements: unknown;
  readonly provides: readonly CraftSchema[];
  readonly clientSchemas: readonly CraftSchema[];
};

type ApplyCraftMiddlewarePipeMember<
  State extends CraftMiddlewareBuilderState,
  Member extends AnyCraftMiddlewarePipeMember,
> = Member extends AnyCraftMiddleware
  ? {
      readonly schemas: readonly [
        ...State['schemas'],
        ...MiddlewareSchemasOf<Member>,
      ];
      readonly contextIn: OverwriteContext<
        State['contextIn'],
        MiddlewareContextOf<Member>
      >;
      readonly error: State['error'] | MiddlewareErrorOf<Member>;
      readonly requirements:
        | State['requirements']
        | MiddlewareRequirementsOf<Member>;
      readonly provides: readonly [
        ...State['provides'],
        ...ClientMiddlewareProvidesOf<Member>,
      ];
      readonly clientSchemas: readonly [
        ...State['clientSchemas'],
        ...MiddlewareClientContextsOf<Member>,
      ];
    }
  : Member extends AnyCraftClientMiddleware
    ? {
        readonly schemas: State['schemas'];
        readonly contextIn: OverwriteContext<
          State['contextIn'],
          ClientMiddlewareContextOf<Member>
        >;
        readonly error: State['error'];
        readonly requirements: State['requirements'];
        readonly provides: readonly [
          ...State['provides'],
          ...ClientMiddlewareProvidesOf<Member>,
        ];
        readonly clientSchemas: State['clientSchemas'];
      }
    : Member extends CraftClientContextDeclaration<infer Schema>
      ? {
          readonly schemas: State['schemas'];
          readonly contextIn: State['contextIn'];
          readonly error: State['error'];
          readonly requirements: State['requirements'];
          readonly provides: State['provides'];
          readonly clientSchemas: readonly [...State['clientSchemas'], Schema];
        }
      : State;

type ApplyCraftMiddlewarePipe<
  State extends CraftMiddlewareBuilderState,
  Members extends readonly AnyCraftMiddlewarePipeMember[],
> = Members extends readonly [
  infer Head extends AnyCraftMiddlewarePipeMember,
  ...infer Tail extends readonly AnyCraftMiddlewarePipeMember[],
]
  ? ApplyCraftMiddlewarePipe<ApplyCraftMiddlewarePipeMember<State, Head>, Tail>
  : State;

type CraftMiddlewareBuilderFromState<
  Id extends string,
  State extends CraftMiddlewareBuilderState,
> = CraftMiddlewareBuilder<
  Id,
  State['schemas'],
  State['contextIn'],
  State['error'],
  State['requirements'],
  State['provides'],
  State['clientSchemas']
>;

export interface CraftMiddlewareBuilder<
  Id extends string,
  Schemas extends readonly CraftSchema[],
  ContextIn extends MiddlewareContext,
  Error,
  Requirements,
  Provides extends readonly CraftSchema[] = readonly [],
  ClientSchemas extends readonly CraftSchema[] = readonly [],
> {
  readonly pipe: <
    const Members extends readonly AnyCraftMiddlewarePipeMember[],
  >(
    ...members: Members
  ) => CraftMiddlewareBuilderFromState<
    Id,
    ApplyCraftMiddlewarePipe<
      {
        readonly schemas: Schemas;
        readonly contextIn: ContextIn;
        readonly error: Error;
        readonly requirements: Requirements;
        readonly provides: Provides;
        readonly clientSchemas: ClientSchemas;
      },
      Members
    >
  >;
  readonly use: {
    <Middleware extends AnyCraftMiddleware>(
      middleware: Middleware,
    ): CraftMiddlewareBuilder<
      Id,
      readonly [...Schemas, ...MiddlewareSchemasOf<Middleware>],
      OverwriteContext<ContextIn, MiddlewareContextOf<Middleware>>,
      Error | MiddlewareErrorOf<Middleware>,
      Requirements | MiddlewareRequirementsOf<Middleware>,
      Provides,
      readonly [...ClientSchemas, ...MiddlewareClientContextsOf<Middleware>]
    >;
    <Middleware extends AnyCraftClientMiddleware>(
      middleware: Middleware,
    ): CraftMiddlewareBuilder<
      Id,
      Schemas,
      ContextIn,
      Error,
      Requirements,
      readonly [...Provides, ...ClientMiddlewareProvidesOf<Middleware>],
      ClientSchemas
    >;
  };
  readonly input: <Schema extends CraftSchema>(
    schema: Schema,
  ) => CraftMiddlewareBuilder<
    Id,
    readonly [...Schemas, Schema],
    ContextIn,
    Error,
    Requirements,
    Provides,
    ClientSchemas
  >;
  readonly clientContext: <Schema extends CraftSchema>(
    schema: Schema,
  ) => CraftMiddlewareBuilder<
    Id,
    Schemas,
    ContextIn,
    Error,
    Requirements,
    Provides,
    readonly [...ClientSchemas, Schema]
  >;
  readonly provides: <Schema extends CraftSchema>(
    schema: Schema,
  ) => CraftMiddlewareBuilder<
    Id,
    Schemas,
    ContextIn,
    Error,
    Requirements,
    readonly [...Provides, Schema],
    ClientSchemas
  >;
  readonly server: <Output>(
    run: (context: MiddlewareRunContext<Schemas, ContextIn>) => Output,
  ) => CraftMiddleware<
    Id,
    Schemas,
    MiddlewareSuccess<Output>,
    OverwriteContext<ContextIn, MiddlewareContextOutput<Output>>,
    Error | MiddlewareFailure<Output>,
    ClientSchemas,
    Requirements
  >;
  readonly client: <ContextOut extends MiddlewareContext>(
    run: (
      context: ClientMiddlewareRunContext<ContextIn>,
    ) => Generator<unknown, ContextOut, unknown>,
  ) => CraftClientMiddleware<
    Id,
    Provides,
    OverwriteContext<ContextIn, ContextOut>
  >;
}

export function craftMiddleware<const Id extends string>(
  id: Id,
): CraftMiddlewareBuilder<
  Id,
  readonly [],
  Record<never, never>,
  never,
  never,
  readonly [],
  readonly []
> {
  assertMiddlewareId(id);
  return makeBuilder(id, [], [], [], []) as CraftMiddlewareBuilder<
    Id,
    readonly [],
    Record<never, never>,
    never,
    never,
    readonly [],
    readonly []
  >;
}

type AnyMiddlewareValue = AnyCraftMiddleware | AnyCraftClientMiddleware;

function makeBuilder(
  id: string,
  inputs: readonly CraftSchema[],
  dependencies: readonly AnyMiddlewareValue[],
  provides: readonly CraftSchema[],
  clientContexts: readonly CraftSchema[],
): unknown {
  return {
    pipe(...members: AnyCraftMiddlewarePipeMember[]) {
      let nextInputs = inputs;
      let nextDependencies = dependencies;
      let nextProvides = provides;
      let nextClientContexts = clientContexts;
      for (const member of members) {
        if (isClientContextDeclaration(member)) {
          nextClientContexts = [...nextClientContexts, member.schema];
          continue;
        }
        nextInputs =
          member.kind === 'server-function-middleware'
            ? [...nextInputs, ...member.inputs]
            : nextInputs;
        nextDependencies = [...nextDependencies, member];
        nextProvides =
          member.kind === 'client-function-middleware'
            ? [...nextProvides, ...member.provides]
            : nextProvides;
        nextClientContexts =
          member.kind === 'server-function-middleware'
            ? [...nextClientContexts, ...member.clientContexts]
            : nextClientContexts;
      }
      return makeBuilder(
        id,
        nextInputs,
        nextDependencies,
        nextProvides,
        nextClientContexts,
      );
    },
    use(middleware: AnyMiddlewareValue) {
      return makeBuilder(
        id,
        middleware.kind === 'server-function-middleware'
          ? [...inputs, ...middleware.inputs]
          : inputs,
        [...dependencies, middleware],
        middleware.kind === 'client-function-middleware'
          ? [...provides, ...middleware.provides]
          : provides,
        middleware.kind === 'server-function-middleware'
          ? [...clientContexts, ...middleware.clientContexts]
          : clientContexts,
      );
    },
    input(schema: CraftSchema) {
      return makeBuilder(
        id,
        [...inputs, schema],
        dependencies,
        provides,
        clientContexts,
      );
    },
    provides(schema: CraftSchema) {
      return makeBuilder(
        id,
        inputs,
        dependencies,
        [...provides, schema],
        clientContexts,
      );
    },
    clientContext(schema: CraftSchema) {
      return makeBuilder(id, inputs, dependencies, provides, [
        ...clientContexts,
        schema,
      ]);
    },
    server(run: CraftMiddleware['run']) {
      const middleware = {
        kind: 'server-function-middleware',
        id,
        inputs,
        clientContexts,
        dependencies: assertSameFamily(
          id,
          dependencies,
          'server-function-middleware',
        ),
        run,
        *[Symbol.iterator](): Generator<
          MiddlewareYieldRequest,
          unknown,
          unknown
        > {
          return yield { [MIDDLEWARE_YIELD]: true as const, middleware };
        },
      } as unknown as AnyCraftMiddleware;
      return Object.freeze(middleware);
    },
    client(run: CraftClientMiddleware['run']) {
      const middleware: AnyCraftClientMiddleware = {
        kind: 'client-function-middleware' as const,
        id,
        provides,
        dependencies: assertSameFamily(
          id,
          dependencies,
          'client-function-middleware',
        ),
        run,
        *[Symbol.iterator]() {
          return yield* createClientMiddlewareYieldable(middleware);
        },
      };
      return Object.freeze(middleware);
    },
  };
}

function isClientContextDeclaration(
  value: AnyCraftMiddlewarePipeMember,
): value is CraftClientContextDeclaration {
  return value.kind === 'server-function-client-context';
}

function assertSameFamily<Kind extends AnyMiddlewareValue['kind']>(
  id: string,
  dependencies: readonly AnyMiddlewareValue[],
  kind: Kind,
): readonly Extract<AnyMiddlewareValue, { kind: Kind }>[] {
  for (const dependency of dependencies) {
    if (dependency.kind !== kind) {
      throw new Error(
        `Middleware "${id}" is a ${kind === 'client-function-middleware' ? 'client' : 'server'} middleware but depends on "${dependency.id}", which is a ${dependency.kind === 'client-function-middleware' ? 'client' : 'server'} middleware. A chain cannot mix both families.`,
      );
    }
  }
  return dependencies as readonly Extract<AnyMiddlewareValue, { kind: Kind }>[];
}

export function isCraftMiddleware(value: unknown): value is AnyCraftMiddleware {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { kind?: unknown }).kind === 'server-function-middleware'
  );
}

export function flattenMiddlewares(
  middlewares: readonly AnyCraftMiddleware[],
): readonly AnyCraftMiddleware[] {
  return flattenMiddlewareGraph(middlewares);
}

export function collectMiddlewareSchemas(
  contractInput: CraftSchema,
  middlewares: readonly AnyCraftMiddleware[],
): readonly CraftSchema[] {
  const schemas: CraftSchema[] = [contractInput];
  for (const middleware of flattenMiddlewares(middlewares)) {
    for (const schema of middleware.inputs)
      if (!schemas.includes(schema)) schemas.push(schema);
  }
  return schemas;
}

export function collectMiddlewareClientContextSchemas(
  contractClientContext: CraftSchema | undefined,
  middlewares: readonly AnyCraftMiddleware[],
): readonly CraftSchema[] {
  const schemas = contractClientContext ? [contractClientContext] : [];
  for (const middleware of flattenMiddlewares(middlewares)) {
    for (const schema of middleware.clientContexts)
      if (!schemas.includes(schema)) schemas.push(schema);
  }
  return schemas;
}

export type MiddlewareChainHandler = (context: {
  readonly input: unknown;
  readonly context: MiddlewareContext;
  readonly runMiddleware: (middleware: AnyCraftMiddleware) => Promise<unknown>;
}) => unknown;

async function driveServerGenerator<T>(
  iterator: Generator<unknown, T, unknown>,
  execute: (
    middleware: AnyCraftMiddleware,
    path: readonly string[],
  ) => Promise<unknown>,
  path: readonly string[],
): Promise<T> {
  let step = iterator.next();
  while (!step.done) {
    const yielded = step.value;
    try {
      if (isMiddlewareYieldRequest(yielded))
        step = iterator.next(await execute(yielded.middleware, path));
      else if (isPromiseAwaitRequest(yielded))
        step = iterator.next(await yielded.value);
      else if (
        yielded &&
        typeof (yielded as PromiseLike<unknown>).then === 'function'
      )
        step = iterator.next(await yielded);
      else
        throw new Error(
          'Unsupported value yielded by a server function generator. Yield a middleware or a promise.',
        );
    } catch (error) {
      step =
        iterator.throw?.(error) ??
        (() => {
          throw error;
        })();
    }
  }
  if (isCraftException(step.value)) throw step.value;
  return step.value;
}
function isMiddlewareYieldRequest(
  value: unknown,
): value is MiddlewareYieldRequest {
  return !!value && typeof value === 'object' && MIDDLEWARE_YIELD in value;
}
async function evaluateServerValue(
  value: unknown,
  execute: (
    middleware: AnyCraftMiddleware,
    path: readonly string[],
  ) => Promise<unknown>,
  path: readonly string[],
): Promise<unknown> {
  if (typeof value === 'function')
    return evaluateServerValue((value as () => unknown)(), execute, path);
  if (value && typeof (value as PromiseLike<unknown>).then === 'function')
    return evaluateServerValue(await value, execute, path);
  if (value && typeof (value as Iterator<unknown>).next === 'function') {
    try {
      return await driveServerGenerator(
        value as Generator<unknown, unknown, unknown>,
        execute,
        path,
      );
    } catch (error) {
      if (isCraftGenShortCircuit(error)) throw error.exception;
      throw error;
    }
  }
  if (isCraftException(value)) throw value;
  return value;
}

function normalizeMiddlewareResult(
  value: unknown,
): CraftMiddlewareResult<unknown> {
  if (typeof value === 'object' && value !== null && 'value' in value) {
    const candidate = value as { value: unknown; context?: unknown };
    return {
      value: candidate.value,
      context:
        typeof candidate.context === 'object' && candidate.context !== null
          ? (candidate.context as MiddlewareContext)
          : undefined,
    };
  }
  return { value };
}

export function runMiddlewareChain(
  middlewares: readonly AnyCraftMiddleware[],
  input: unknown,
  handler: MiddlewareChainHandler,
  _clientContext: MiddlewareContext = {},
  resolve: <Value>(
    dependency: ServerFunctionDependency<Value>,
  ) => Value = () => {
    throw new Error(
      'This server middleware requires DI, but no server runtime resolver was provided.',
    );
  },
): Promise<unknown> {
  const chain = flattenMiddlewares(middlewares);
  const cache = new Map<string, Promise<unknown>>();
  let context: MiddlewareContext = {};
  const execute = (
    middleware: AnyCraftMiddleware,
    path: readonly string[] = [],
  ): Promise<unknown> => {
    if (path.includes(middleware.id))
      return Promise.reject(
        new Error(`Cyclic middleware execution involving "${middleware.id}".`),
      );
    const cached = cache.get(middleware.id);
    if (cached) return cached;
    const nextPath = [...path, middleware.id];
    const work = Promise.resolve().then(async () => {
      const result = await evaluateServerValue(
        middleware.run({
          input: input as never,
          context: context as never,
          requestContext: _clientContext as Record<string, unknown>,
          resolve,
        }) as unknown,
        execute,
        nextPath,
      );
      if (isCraftException(result)) throw result;
      const normalized = normalizeMiddlewareResult(result);
      const published = normalized.context ?? {};
      context = { ...context, ...published };
      return normalized.value;
    });
    cache.set(middleware.id, work);
    return work;
  };
  return (async () => {
    for (const middleware of chain) await execute(middleware);
    return evaluateServerValue(
      handler({
        input,
        context,
        runMiddleware: (middleware) => execute(middleware, []),
      }),
      execute,
      [],
    );
  })();
}
