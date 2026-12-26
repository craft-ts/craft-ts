import {
  assertServerFunctionId,
  serverFunctionContract,
  type ServerFunctionContract,
  type ServerFunctionExposure,
  type ServerFunctionContractFileInputs,
  type ServerFunctionDistinctFileKeys,
} from './server-function-contract';
import type {
  ServerFunctionFiles,
  ServerFunctionReceivedFiles,
} from './server-function-files';
import type {
  ServerFunctionPipe,
  ServerFunctionDependency,
} from './client-di-requirement';
import {
  collectMiddlewareClientContextSchemas,
  collectMiddlewareSchemas,
  runMiddlewareChain,
  type AnyCraftMiddleware,
  type MergedMiddlewareContext,
  type MergedMiddlewareError,
  type MergeSchemaInputs,
  type MergeSchemaOutputs,
  type MiddlewareClientContextsOfAll,
  type MiddlewareSchemasOf,
  type MiddlewareSchemasOfAll,
} from './server-function-middleware';
import type {
  MergeOptionalSchemaInputs,
  MergeOptionalSchemaOutputs,
} from './middleware-schema-shared';
import type { AnyServerLayer } from './server-layer';
import type { CraftSchema } from './schema-validation';
import {
  CRAFT_EXCEPTION_SYMBOL,
  type AnyCraftException,
} from './craft-exception';
import { requestContextForHandshake } from './craft-request-context';

/** Résout un token dans le DI **du serveur**, via le `runtime` du registre. */
export type ServerFunctionResolver = <Value>(
  token: ServerFunctionDependency<Value>,
) => Value;

type ContractClientContextSchemas<
  Contract extends ServerFunctionContract<any, any, any>,
> =
  Contract extends ServerFunctionContract<
    any,
    any,
    any,
    any,
    infer ClientContextSchema
  >
    ? [ClientContextSchema] extends [CraftSchema]
      ? readonly [ClientContextSchema]
      : readonly []
    : readonly [];

/**
 * Le canal du contexte client, fusionné comme celui de l'input : le schéma
 * déclaré par la fonction, suivi de ceux exigés par ses middleware.
 */
export type ServerFunctionClientContextSchemas<
  Contract extends ServerFunctionContract<any, any, any>,
  Middlewares extends readonly AnyCraftMiddleware[],
> = readonly [
  ...ContractClientContextSchemas<Contract>,
  ...MiddlewareClientContextsOfAll<Middlewares>,
];

export type ServerFunctionHandlerContext<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[] = readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[] = readonly [],
  Schemas extends readonly CraftSchema[] = readonly [Contract['input']],
> = {
  /**
   * Input validé : la fusion des sorties du schéma du contrat et de tous les
   * schémas déclarés par les middleware de la chaîne.
   */
  readonly input: MergeSchemaOutputs<Schemas>;
  /** Contexte produit par la chaîne de middleware, fusionné dans l'ordre. */
  readonly context: MergedMiddlewareContext<Middlewares>;
  /** Executes a declared middleware on demand, with per-invocation memoization. */
  readonly runMiddleware: (middleware: AnyCraftMiddleware) => Promise<unknown>;
  /**
   * Contexte envoyé par le **navigateur**, validé par le schéma du contrat.
   *
   * Délibérément séparé de `context` : c'est une déclaration du client, pas une
   * donnée de confiance. Un middleware serveur doit la confronter à la vraie
   * session avant d'en faire quoi que ce soit.
   */
  readonly clientContext: MergeOptionalSchemaOutputs<
    ServerFunctionClientContextSchemas<Contract, Middlewares>
  >;
  /** Validated client data indexed by named handshake, isolated per invocation. */
  readonly requestContext: Readonly<Record<string, unknown>>;
  readonly resolve: ServerFunctionResolver;
  readonly pipes: Pipes;
  /** Aborts when the HTTP client disconnects or the invocation times out. */
  readonly signal: AbortSignal;
  /** Stable correlation id; never contains request payload data. */
  readonly requestId?: string;
} & ServerFunctionFilesContext<Contract>;

/** `files`, for the functions whose contract declares them. */
type ServerFunctionFilesContext<Contract> = Contract extends {
  readonly files: infer Files;
}
  ? { readonly files: ServerFunctionReceivedFiles<Files> }
  : unknown;

export type ServerFunctionHandler<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[] = readonly ServerFunctionPipe[],
  Output = unknown,
  Middlewares extends readonly AnyCraftMiddleware[] = readonly [],
  Schemas extends readonly CraftSchema[] = readonly [Contract['input']],
> = (
  context: ServerFunctionHandlerContext<Contract, Pipes, Middlewares, Schemas>,
) => Output;

/** Payload returned by an HTTP error exposure callback. */
export type ServerFunctionPublicError = Readonly<{
  readonly code: string;
  readonly status?: number;
  readonly message?: string;
  /** Properties explicitly allowed to cross the HTTP boundary. */
  readonly payload?: Readonly<Record<string, unknown>>;
}>;

type HandlerFailures<Output> =
  Output extends PromiseLike<infer Value>
    ? HandlerFailures<Value>
    : Output extends Generator<infer Yielded, infer Returned, infer _Next>
      ? Extract<
          Yielded,
          import('./craft-gen').CraftGenExceptionMarker<unknown>
        > extends import('./craft-gen').CraftGenExceptionMarker<infer Failure>
        ? Failure | Extract<Returned, AnyCraftException>
        : Extract<Returned, AnyCraftException>
      : Extract<Output, AnyCraftException>;

type HandlerSuccess<Output> =
  Output extends PromiseLike<infer Value>
    ? HandlerSuccess<Value>
    : Output extends Generator<infer _Yielded, infer Returned, infer _Next>
      ? HandlerSuccess<Returned>
      : Exclude<Output, AnyCraftException>;

type TaggedErrorOf<Error> = Extract<Error, { readonly _tag: string }>;

/**
 * The callback sees the Craft exception's business payload.
 */
export type ServerFunctionErrorPayload<Error> = Error extends {
  readonly [CRAFT_EXCEPTION_SYMBOL]: true;
  readonly payload: infer Payload;
}
  ? Payload
  : never;

export type ServerFunctionErrorExposure<Error> = [
  TaggedErrorOf<Error>,
] extends [never]
  ? Record<never, never>
  : {
      readonly [Tag in TaggedErrorOf<Error>['_tag']]: (
        errorPayload: ServerFunctionErrorPayload<
          Extract<TaggedErrorOf<Error>, { readonly _tag: Tag }>
        >,
      ) => ServerFunctionPublicError;
    };

type ServerFunctionErrorExposureOf<
  Output,
  Middlewares extends readonly AnyCraftMiddleware[] = readonly [],
> = ServerFunctionErrorExposure<
  HandlerFailures<Output> | MergedMiddlewareError<Middlewares>
>;

/** Compile-time marker added only after `.exposeErrors(...)` was called. */
export const SERVER_FUNCTION_ERRORS_EXPOSED = Symbol(
  'craft.server-function.errors-exposed',
);

export type ServerFunctionDefinition<
  Contract extends ServerFunctionContract<
    any,
    any,
    any
  > = ServerFunctionContract,
  Pipes extends readonly ServerFunctionPipe[] = readonly ServerFunctionPipe[],
  Output = unknown,
  Middlewares extends
    readonly AnyCraftMiddleware[] = readonly AnyCraftMiddleware[],
> = {
  readonly kind: 'server-function';
  /** Selects whether the registry must hand the result to an opaque adapter. */
  readonly programMode?: 'portable';
  readonly contract: Contract;
  readonly pipes: Pipes;
  readonly middlewares: Middlewares;
  /**
   * Couches composées par `.pipe(...)`, dans l'ordre déclaré. Séparées des
   * middleware : elles ne déclarent ni schéma ni contexte client, seulement une
   * composition de programme.
   */
  readonly layers?: readonly AnyServerLayer[];
  /** Schéma du contrat suivi de ceux des middleware, dédupliqués. */
  readonly inputSchemas: readonly CraftSchema[];
  /** Idem pour le contexte client attendu du navigateur. */
  readonly clientContextSchemas: readonly CraftSchema[];
  readonly handler: ServerFunctionHandler<Contract, Pipes, Output, Middlewares>;
  readonly errorExposure?: unknown;
  exposeErrors?(
    exposure: ServerFunctionErrorExposureOf<Output, Middlewares>,
  ): ServerFunctionDefinition<Contract, Pipes, Output, Middlewares>;
  readonly invoke: (
    input: unknown,
    runtime?: ServerFunctionRuntime,
    clientContext?: Record<string, unknown>,
    /** Checked files, for a function that declares `files`. */
    files?: Readonly<Record<string, unknown>>,
  ) => Output | Promise<HandlerSuccess<Output>>;
};

/** A definition that explicitly chose its HTTP error exposure policy. */
export type ExposedServerFunctionDefinition<
  Contract extends ServerFunctionContract<
    any,
    any,
    any
  > = ServerFunctionContract,
  Pipes extends readonly ServerFunctionPipe[] = readonly ServerFunctionPipe[],
  Output = unknown,
  Middlewares extends
    readonly AnyCraftMiddleware[] = readonly AnyCraftMiddleware[],
> = Omit<
  ServerFunctionDefinition<Contract, Pipes, Output, Middlewares>,
  'errorExposure' | 'exposeErrors'
> & {
  readonly errorExposure: unknown;
  readonly [SERVER_FUNCTION_ERRORS_EXPOSED]: true;
};

/** Definition returned by `.handler(...)`, before the exposure policy exists. */
export type UnexposedServerFunctionDefinition<
  Contract extends ServerFunctionContract<
    any,
    any,
    any
  > = ServerFunctionContract,
  Pipes extends readonly ServerFunctionPipe[] = readonly ServerFunctionPipe[],
  Output = unknown,
  Middlewares extends
    readonly AnyCraftMiddleware[] = readonly AnyCraftMiddleware[],
> = Omit<
  ServerFunctionDefinition<Contract, Pipes, Output, Middlewares>,
  'exposeErrors'
> & {
  exposeErrors(
    exposure: ServerFunctionErrorExposureOf<Output, Middlewares>,
  ): ExposedServerFunctionDefinition<Contract, Pipes, Output, Middlewares>;
};

/** Vrai dès que la fonction attend un contexte du navigateur. */
export function requiresClientContext(
  definition: ServerFunctionDefinition<any, any, any, any>,
): boolean {
  return (definition.clientContextSchemas ?? []).length > 0;
}

export type ServerFunctionRuntime = {
  readonly resolve?: <Value>(
    dependency: ServerFunctionDependency<Value>,
  ) => Value;
  readonly signal?: AbortSignal;
  readonly requestId?: string;
};

/**
 * Handlers are plain functions, promises, or Craft generators.
 */
type HandlerOutputConstraint = unknown;

/** Injecte les canaux d'erreur et de dépendances des middleware dans la sortie. */
type ComposedOutput<Output> = Output;

export type ServerFunctionBuilder<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[] = readonly [],
  Schemas extends readonly CraftSchema[] = readonly [Contract['input']],
> = {
  readonly pipe: <Pipe extends ServerFunctionPipe>(
    pipe: Pipe,
  ) => ServerFunctionBuilder<
    Contract,
    readonly [...Pipes, Pipe],
    Middlewares,
    Schemas
  >;
  readonly use: <Middleware extends AnyCraftMiddleware>(
    middleware: Middleware,
  ) => ServerFunctionBuilder<
    Contract,
    Pipes,
    readonly [...Middlewares, Middleware],
    readonly [...Schemas, ...MiddlewareSchemasOf<Middleware>]
  >;
  readonly handler: <Output extends HandlerOutputConstraint>(
    handler: ServerFunctionHandler<
      Contract,
      Pipes,
      Output,
      Middlewares,
      Schemas
    >,
  ) => UnexposedServerFunctionDefinition<
    Contract,
    Pipes,
    ComposedOutput<Output>,
    Middlewares
  >;
};

export function serverFunction<
  const Id extends string,
  Schema extends CraftSchema,
>(
  id: Id,
  input: Schema,
): ServerFunctionBuilder<
  ServerFunctionContract<Schema, 'server', undefined, Id>,
  readonly []
>;
export function serverFunction<
  const Id extends string,
  Schema extends CraftSchema,
  Exposure extends ServerFunctionExposure,
  const Files extends ServerFunctionFiles,
  OutputSchema extends CraftSchema | undefined = undefined,
  ClientContextSchema extends CraftSchema | undefined = undefined,
>(
  id: Id,
  input: Schema,
  options: {
    readonly exposure: Exposure;
    readonly output?: OutputSchema;
    readonly clientContext?: ClientContextSchema;
    readonly codecExemption?: string;
    /** Files the function takes, next to the input schema. */
    readonly files: Files & ServerFunctionDistinctFileKeys<Schema, Files>;
  },
): ServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    Id,
    ClientContextSchema
  > & { readonly files: Files },
  readonly []
>;
export function serverFunction<
  const Id extends string,
  Schema extends CraftSchema,
  Exposure extends ServerFunctionExposure,
  OutputSchema extends CraftSchema | undefined = undefined,
  ClientContextSchema extends CraftSchema | undefined = undefined,
>(
  id: Id,
  input: Schema,
  options: {
    readonly exposure: Exposure;
    readonly output?: OutputSchema;
    readonly clientContext?: ClientContextSchema;
    readonly codecExemption?: string;
  },
): ServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    Id,
    ClientContextSchema
  >,
  readonly []
>;
export function serverFunction<
  Schema extends CraftSchema,
  Exposure extends ServerFunctionExposure,
  OutputSchema extends CraftSchema | undefined,
  const Files extends ServerFunctionFiles,
  ClientContextSchema extends CraftSchema | undefined = CraftSchema | undefined,
>(
  contract: ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    string,
    ClientContextSchema
  > & { readonly files: Files },
): ServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    string,
    ClientContextSchema
  > & { readonly files: Files },
  readonly []
>;
export function serverFunction<
  Schema extends CraftSchema,
  Exposure extends ServerFunctionExposure,
  OutputSchema extends CraftSchema | undefined,
  ClientContextSchema extends CraftSchema | undefined = CraftSchema | undefined,
>(
  contract: ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    string,
    ClientContextSchema
  >,
): ServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    string,
    ClientContextSchema
  >,
  readonly []
>;
export function serverFunction<
  const Id extends string,
  Schema extends CraftSchema,
  Exposure extends ServerFunctionExposure,
  OutputSchema extends CraftSchema | undefined = undefined,
  ClientContextSchema extends CraftSchema | undefined = undefined,
>(
  contractOrId: Id | ServerFunctionContract<Schema, Exposure, OutputSchema>,
  input?: Schema,
  options?: {
    readonly exposure?: Exposure;
    readonly output?: OutputSchema;
    readonly clientContext?: ClientContextSchema;
    readonly codecExemption?: string;
    readonly files?: ServerFunctionFiles;
  },
): ServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    Id,
    ClientContextSchema
  >,
  readonly []
> {
  const contract = (
    typeof contractOrId === 'string'
      ? serverFunctionContract({
          id: contractOrId,
          input: input as Schema,
          exposure: options?.exposure ?? 'server',
          output: options?.output,
          clientContext: options?.clientContext,
          codecExemption: options?.codecExemption,
          ...(options?.files === undefined
            ? {}
            : { files: options.files as never }),
        })
      : contractOrId
  ) as ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    Id,
    ClientContextSchema
  >;
  assertServerFunctionId(contract.id);

  return createBuilder(contract, [] as readonly [], [] as readonly []);
}

function createBuilder<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[],
>(
  contract: Contract,
  pipes: Pipes,
  middlewares: Middlewares,
): ServerFunctionBuilder<Contract, Pipes, Middlewares> {
  return {
    pipe(pipe: ServerFunctionPipe) {
      return createBuilder(
        contract,
        [...pipes, pipe] as readonly [...Pipes, ServerFunctionPipe],
        middlewares,
      ) as never;
    },
    use(middleware: AnyCraftMiddleware) {
      return createBuilder(contract, pipes, [
        ...middlewares,
        middleware,
      ] as readonly [...Middlewares, typeof middleware]) as never;
    },
    handler(
      handler: ServerFunctionHandler<Contract, Pipes, unknown, Middlewares>,
    ) {
      return createDefinition(contract, pipes, middlewares, handler) as never;
    },
  } as unknown as ServerFunctionBuilder<Contract, Pipes, Middlewares>;
}

function createDefinition<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[],
  Output,
>(
  contract: Contract,
  pipes: Pipes,
  middlewares: Middlewares,
  handler: ServerFunctionHandler<Contract, Pipes, Output, Middlewares>,
  errorExposure?: ServerFunctionErrorExposureOf<Output, Middlewares>,
): UnexposedServerFunctionDefinition<Contract, Pipes, Output, Middlewares> {
  const clientContextSchemas = collectMiddlewareClientContextSchemas(
    contract.clientContext as CraftSchema | undefined,
    middlewares,
  );
  return {
    kind: 'server-function',
    contract,
    pipes,
    middlewares,
    inputSchemas: collectMiddlewareSchemas(contract.input, middlewares),
    clientContextSchemas,
    handler,
    ...(errorExposure === undefined ? {} : { errorExposure }),
    exposeErrors(exposure) {
      return {
        ...createDefinition(contract, pipes, middlewares, handler, exposure),
        [SERVER_FUNCTION_ERRORS_EXPOSED]: true,
      } as ExposedServerFunctionDefinition<
        Contract,
        Pipes,
        Output,
        Middlewares
      >;
    },
    invoke(input, runtime, clientContext, files) {
      const resolve: ServerFunctionResolver = (token) => {
        if (!runtime?.resolve) {
          throw new Error(
            `Server function "${contract.id}" requires DI, but no server runtime resolver was provided.`,
          );
        }
        return runtime.resolve(token);
      };
      const requestContext: Record<string, unknown> = {};
      for (const schema of clientContextSchemas) {
        const declaration = requestContextForHandshake(schema);
        if (declaration) requestContext[declaration.key] = clientContext ?? {};
      }
      const call = (
        context: Record<string, unknown>,
        runMiddleware: (middleware: AnyCraftMiddleware) => Promise<unknown>,
      ): Output =>
        handler({
          input: input as never,
          context: context as never,
          runMiddleware,
          clientContext: (clientContext ?? {}) as never,
          requestContext,
          resolve,
          pipes,
          signal: runtime?.signal ?? NEVER_ABORT_SIGNAL,
          ...(runtime?.requestId ? { requestId: runtime.requestId } : {}),
          ...(files ? { files } : {}),
        } as ServerFunctionHandlerContext<Contract, Pipes, Middlewares>);

      const program = runMiddlewareChain(
        middlewares,
        input,
        ({ context, runMiddleware }) => call(context, runMiddleware),
        requestContext,
        resolve,
      );
      return program as Promise<HandlerSuccess<Output>>;
    },
  };
}

const NEVER_ABORT_SIGNAL = new AbortController().signal;

/**
 * Ce que l'appelant doit fournir : le schéma du contrat et ceux des middleware,
 * côté entrée. La façade client reste donc alignée sur ce que le registre valide.
 */
export type ServerFunctionInput<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
> =
  Definition extends ServerFunctionDefinition<
    infer Contract,
    any,
    any,
    infer Middlewares
  >
    ? MergeSchemaInputs<
        readonly [Contract['input'], ...MiddlewareSchemasOfAll<Middlewares>]
      > &
        ServerFunctionContractFileInputs<Contract>
    : never;

/** Ce que le navigateur doit produire pour cette fonction. */
export type ServerFunctionExpectedClientContext<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
> =
  Definition extends ServerFunctionDefinition<
    infer Contract,
    any,
    any,
    infer Middlewares
  >
    ? MergeOptionalSchemaInputs<
        ServerFunctionClientContextSchemas<Contract, Middlewares>
      >
    : Record<never, never>;

export type ServerFunctionOutput<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
> =
  Definition extends ServerFunctionDefinition<any, any, infer Output, any>
    ? Output
    : never;

type AwaitedServerFunctionOutput<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
> = Awaited<ServerFunctionOutput<Definition>>;

export type ServerFunctionSuccess<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
> = HandlerSuccess<AwaitedServerFunctionOutput<Definition>>;

export type ServerFunctionError<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
> =
  Definition extends ServerFunctionDefinition<
    any,
    any,
    infer Output,
    infer Middlewares
  >
    ? HandlerFailures<Awaited<Output>> | MergedMiddlewareError<Middlewares>
    : never;

/**
 * `serverFunction` pré-équipé d'une chaîne de middleware serveur par défaut.
 *
 * Sucre volontairement léger : la factory ne fait qu'appliquer `.use(...)` dans
 * l'ordre donné avant de rendre la main au builder habituel. Les middleware par
 * défaut sont donc soumis aux mêmes règles que les autres — aplatissement,
 * déduplication par id, fusion des schémas — et une fonction peut toujours en
 * ajouter les siens par-dessus.
 */
export type ServerFunctionFactory<
  Defaults extends readonly AnyCraftMiddleware[],
> = {
  <const Id extends string, Schema extends CraftSchema>(
    id: Id,
    input: Schema,
  ): ServerFunctionBuilder<
    ServerFunctionContract<Schema, 'server', undefined, Id>,
    readonly [],
    Defaults,
    readonly [Schema, ...MiddlewareSchemasOfAll<Defaults>]
  >;
  <
    const Id extends string,
    Schema extends CraftSchema,
    Exposure extends ServerFunctionExposure,
    const Files extends ServerFunctionFiles,
    OutputSchema extends CraftSchema | undefined = undefined,
    ClientContextSchema extends CraftSchema | undefined = undefined,
  >(
    id: Id,
    input: Schema,
    options: {
      readonly exposure: Exposure;
      readonly output?: OutputSchema;
      readonly clientContext?: ClientContextSchema;
      readonly codecExemption?: string;
      readonly files: Files & ServerFunctionDistinctFileKeys<Schema, Files>;
    },
  ): ServerFunctionBuilder<
    ServerFunctionContract<
      Schema,
      Exposure,
      OutputSchema,
      Id,
      ClientContextSchema
    > & { readonly files: Files },
    readonly [],
    Defaults,
    readonly [Schema, ...MiddlewareSchemasOfAll<Defaults>]
  >;
  <
    const Id extends string,
    Schema extends CraftSchema,
    Exposure extends ServerFunctionExposure,
    OutputSchema extends CraftSchema | undefined = undefined,
    ClientContextSchema extends CraftSchema | undefined = undefined,
  >(
    id: Id,
    input: Schema,
    options: {
      readonly exposure: Exposure;
      readonly output?: OutputSchema;
      readonly clientContext?: ClientContextSchema;
      readonly codecExemption?: string;
    },
  ): ServerFunctionBuilder<
    ServerFunctionContract<
      Schema,
      Exposure,
      OutputSchema,
      Id,
      ClientContextSchema
    >,
    readonly [],
    Defaults,
    readonly [Schema, ...MiddlewareSchemasOfAll<Defaults>]
  >;
};

export function createServerFunctionFactory<
  const Defaults extends readonly AnyCraftMiddleware[],
>(defaultServerMiddlewares: Defaults): ServerFunctionFactory<Defaults> {
  return ((
    id: string,
    input: CraftSchema,
    options?: {
      readonly exposure?: ServerFunctionExposure;
      readonly output?: CraftSchema;
      readonly clientContext?: CraftSchema;
      readonly codecExemption?: string;
      readonly files?: ServerFunctionFiles;
    },
  ) => {
    let builder = serverFunction(id, input, {
      exposure: options?.exposure ?? 'server',
      ...(options?.output === undefined ? {} : { output: options.output }),
      ...(options?.clientContext === undefined
        ? {}
        : { clientContext: options.clientContext }),
      ...(options?.codecExemption === undefined
        ? {}
        : { codecExemption: options.codecExemption }),
      ...(options?.files === undefined
        ? {}
        : { files: options.files as never }),
    }) as unknown as {
      use: (middleware: AnyCraftMiddleware) => typeof builder;
    };
    for (const middleware of defaultServerMiddlewares) {
      builder = builder.use(middleware);
    }
    return builder;
  }) as unknown as ServerFunctionFactory<Defaults>;
}
