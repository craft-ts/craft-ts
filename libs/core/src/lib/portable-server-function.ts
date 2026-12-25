import {
  assertServerFunctionId,
  serverFunctionContract,
  type ServerFunctionContract,
  type ServerFunctionExposure,
} from './server-function-contract';
import type { ServerFunctionFiles } from './server-function-files';
import type { ServerFunctionPipe } from './client-di-requirement';
import {
  collectMiddlewareClientContextSchemas,
  collectMiddlewareSchemas,
  flattenMiddlewares,
  type AnyCraftMiddleware,
  type MergedMiddlewareContext,
} from './server-function-middleware';
import {
  isServerLayer,
  runServerChain,
  type AnyServerLayer,
  type NoContextCollision,
  type ServerChainStep,
  type ServerLayer,
} from './server-layer';
import type {
  MergeSchemaOutputs,
  MiddlewareContext,
  OverwriteContext,
} from './middleware-schema-shared';
import type { CraftSchema } from './schema-validation';
import {
  SERVER_FUNCTION_ERRORS_EXPOSED,
  type ExposedServerFunctionDefinition,
  type UnexposedServerFunctionDefinition,
  type ServerFunctionDefinition,
  type ServerFunctionHandlerContext,
  type ServerFunctionResolver,
} from './server-function';

/**
 * A program is deliberately opaque to the core. It can be a Promise, a Task,
 * an application-defined Task or a synchronous value.
 */
export type ServerProgram<_Success = unknown, _Failure = unknown> = unknown;

export type ServerProgramAdapter<Program = unknown, Output = unknown> = {
  readonly run: (program: Program) => Output | Promise<Output>;
};

/** Useful when the selected program already is the value the registry needs. */
export const nativeServerProgramAdapter: ServerProgramAdapter = {
  run: (value) => value,
};

/** Short alias matching the terminology used in the design document. */
export const nativeAdapter = nativeServerProgramAdapter;

export type PortableServerFunctionHandlerContext<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[],
  Schemas extends readonly CraftSchema[],
  Context extends MiddlewareContext = MergedMiddlewareContext<Middlewares>,
> = Omit<
  ServerFunctionHandlerContext<Contract, Pipes, Middlewares, Schemas>,
  'context'
> & {
  /** Contexte cumulé de la chaîne, dans l'ordre déclaré. */
  readonly context: Context;
};

export type PortableServerFunctionHandler<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[] = readonly ServerFunctionPipe[],
  Output = unknown,
  Middlewares extends readonly AnyCraftMiddleware[] = readonly [],
  Schemas extends readonly CraftSchema[] = readonly [Contract['input']],
  Context extends MiddlewareContext = MergedMiddlewareContext<Middlewares>,
> = (
  context: PortableServerFunctionHandlerContext<
    Contract,
    Pipes,
    Middlewares,
    Schemas,
    Context
  >,
) => Output;

/** Ce qu'une couche voit de l'input : la fusion des schémas déjà collectés. */
type LayerInput<Schemas extends readonly CraftSchema[]> =
  MergeSchemaOutputs<Schemas>;

/** Une couche acceptable ici, plus le refus des clés déjà produites. */
type PipeLayer<
  Schemas extends readonly CraftSchema[],
  Context extends MiddlewareContext,
  Added extends MiddlewareContext,
> = ServerLayer<LayerInput<Schemas>, Context, Added> &
  NoContextCollision<Context, Added>;

type Fold<
  Context extends MiddlewareContext,
  Added extends MiddlewareContext,
> = OverwriteContext<Context, Added>;

/**
 * Le seul argument que `.use(...)` d'une portable accepte : aucun.
 *
 * A server-function middleware is not a portable server layer. Portable functions
 * compose server layers with `.pipe(...)`; use `serverFunction(...).use(...)`
 * for `craftMiddleware(...).server(...)`.
 */
type PortableUseRefused = {
  readonly 'craft: server-function middleware cannot run on a portable function — compose with .pipe(serverLayer(...)), or use serverFunction(...).use(...)': never;
};

export type PortableServerFunctionBuilder<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[] = readonly [],
  Schemas extends readonly CraftSchema[] = readonly [Contract['input']],
  Context extends MiddlewareContext = Record<never, never>,
> = {
  /**
   * Deux formes, distinguées par leur contrat et jamais mélangées :
   *
   * - un **pipe de contrat** (`requireServerPermission(...)`), qui ajoute une
   *   déclaration lue par le registre avant toute exécution ;
   * - une ou plusieurs **couches de programme**, composées en oignon dans
   *   l'ordre déclaré, chacune voyant le contexte cumulé par les précédentes.
   */
  readonly pipe: {
    <A extends MiddlewareContext>(
      a: PipeLayer<Schemas, Context, A>,
    ): PortableServerFunctionBuilder<
      Contract,
      Pipes,
      Middlewares,
      Schemas,
      Fold<Context, A>
    >;
    <A extends MiddlewareContext, B extends MiddlewareContext>(
      a: PipeLayer<Schemas, Context, A>,
      b: PipeLayer<Schemas, Fold<Context, A>, B>,
    ): PortableServerFunctionBuilder<
      Contract,
      Pipes,
      Middlewares,
      Schemas,
      Fold<Fold<Context, A>, B>
    >;
    <
      A extends MiddlewareContext,
      B extends MiddlewareContext,
      C extends MiddlewareContext,
    >(
      a: PipeLayer<Schemas, Context, A>,
      b: PipeLayer<Schemas, Fold<Context, A>, B>,
      c: PipeLayer<Schemas, Fold<Fold<Context, A>, B>, C>,
    ): PortableServerFunctionBuilder<
      Contract,
      Pipes,
      Middlewares,
      Schemas,
      Fold<Fold<Fold<Context, A>, B>, C>
    >;
    <
      A extends MiddlewareContext,
      B extends MiddlewareContext,
      C extends MiddlewareContext,
      D extends MiddlewareContext,
    >(
      a: PipeLayer<Schemas, Context, A>,
      b: PipeLayer<Schemas, Fold<Context, A>, B>,
      c: PipeLayer<Schemas, Fold<Fold<Context, A>, B>, C>,
      d: PipeLayer<Schemas, Fold<Fold<Fold<Context, A>, B>, C>, D>,
    ): PortableServerFunctionBuilder<
      Contract,
      Pipes,
      Middlewares,
      Schemas,
      Fold<Fold<Fold<Fold<Context, A>, B>, C>, D>
    >;
    <
      A extends MiddlewareContext,
      B extends MiddlewareContext,
      C extends MiddlewareContext,
      D extends MiddlewareContext,
      E extends MiddlewareContext,
    >(
      a: PipeLayer<Schemas, Context, A>,
      b: PipeLayer<Schemas, Fold<Context, A>, B>,
      c: PipeLayer<Schemas, Fold<Fold<Context, A>, B>, C>,
      d: PipeLayer<Schemas, Fold<Fold<Fold<Context, A>, B>, C>, D>,
      e: PipeLayer<Schemas, Fold<Fold<Fold<Fold<Context, A>, B>, C>, D>, E>,
    ): PortableServerFunctionBuilder<
      Contract,
      Pipes,
      Middlewares,
      Schemas,
      Fold<Fold<Fold<Fold<Fold<Context, A>, B>, C>, D>, E>
    >;
    /**
     * En dernier à dessein : une couche est un objet, jamais un pipe de
     * contrat, et laisser cette surcharge en tête ferait échouer une première
     * tentative de résolution — ce qui fige le type des callbacks contextuels
     * de `mapContext(...)` avant que le contexte cumulé soit connu.
     */
    <Pipe extends ServerFunctionPipe>(
      pipe: Pipe,
    ): PortableServerFunctionBuilder<
      Contract,
      readonly [...Pipes, Pipe],
      Middlewares,
      Schemas,
      Context
    >;
  };
  /**
   * Refus délibéré, gardé en place pour que le compilateur dise pourquoi.
   *
   * Les middlewares serveur ne font pas partie de la composition par couches
   * d'une fonction portable. Composez avec `.pipe(serverLayer(...))`, ou
   * déclarez la fonction avec `serverFunction(...)` pour utiliser `.use(...)`.
   *
   * @deprecated Jamais appelable ; voir `.pipe(...)`.
   */
  readonly use: (
    middleware: PortableUseRefused,
  ) => PortableServerFunctionBuilder<
    Contract,
    Pipes,
    Middlewares,
    Schemas,
    Context
  >;
  readonly handler: <Output>(
    handler: PortableServerFunctionHandler<
      Contract,
      Pipes,
      Output,
      Middlewares,
      Schemas,
      Context
    >,
  ) => UnexposedServerFunctionDefinition<Contract, Pipes, Output, Middlewares>;
};

export function portableServerFunction<
  const Id extends string,
  Schema extends CraftSchema,
>(
  id: Id,
  input: Schema,
): PortableServerFunctionBuilder<
  ServerFunctionContract<Schema, 'server', undefined, Id>,
  readonly []
>;
export function portableServerFunction<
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
): PortableServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    Id,
    ClientContextSchema
  >,
  readonly []
>;
export function portableServerFunction<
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
): PortableServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    string,
    ClientContextSchema
  > & { readonly files: Files },
  readonly []
>;
export function portableServerFunction<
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
): PortableServerFunctionBuilder<
  ServerFunctionContract<
    Schema,
    Exposure,
    OutputSchema,
    string,
    ClientContextSchema
  >,
  readonly []
>;
export function portableServerFunction(
  contractOrId: string | ServerFunctionContract,
  input?: CraftSchema,
  options?: {
    readonly exposure?: ServerFunctionExposure;
    readonly output?: CraftSchema;
    readonly clientContext?: CraftSchema;
    readonly codecExemption?: string;
  },
): PortableServerFunctionBuilder<any, readonly []> {
  const contract = (
    typeof contractOrId === 'string'
      ? serverFunctionContract({
          id: contractOrId,
          input: input as CraftSchema,
          exposure: options?.exposure ?? 'server',
          output: options?.output,
          clientContext: options?.clientContext,
          codecExemption: options?.codecExemption,
        })
      : contractOrId
  ) as ServerFunctionContract;
  assertServerFunctionId(contract.id);

  return createPortableBuilder(
    contract,
    [] as readonly [],
    [] as readonly [],
    [] as readonly [],
  ) as never;
}

/**
 * Le `.use(...)` portable est refusé avec un diagnostic lisible ; les fonctions
 * portables composent leurs couches avec `.pipe(serverLayer(...))`.
 */
function refuseUse(functionId: string, middleware: unknown): string {
  const named =
    typeof middleware === 'object' &&
    middleware !== null &&
    typeof (middleware as { id?: unknown }).id === 'string'
      ? ` (${isServerLayer(middleware) ? 'server layer' : 'server middleware'} "${(middleware as { id: string }).id}")`
      : '';
  const cause = isServerLayer(middleware)
    ? 'a server layer goes through .pipe(...), not .use(...)'
    : 'server middleware belongs on serverFunction(...).use(...), not in the portable layer chain';
  return (
    `CRAFT_PORTABLE_SERVER_FUNCTION_USE_REFUSED: portableServerFunction("${functionId}").use(...)${named} is refused: ${cause}. ` +
    'Compose a portable function with .pipe(serverLayer(...)), or declare it with serverFunction(...).use(...).'
  );
}

/** Une étape de la chaîne, dans l'ordre où elle a été déclarée. */
type PortableStep = AnyCraftMiddleware | AnyServerLayer;

function createPortableBuilder<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[],
>(
  contract: Contract,
  pipes: Pipes,
  middlewares: Middlewares,
  steps: readonly PortableStep[],
): PortableServerFunctionBuilder<Contract, Pipes, Middlewares> {
  return {
    pipe(...args: readonly unknown[]) {
      const nextPipes = [...pipes] as ServerFunctionPipe[];
      const nextSteps = [...steps];
      for (const argument of args) {
        if (isServerLayer(argument)) nextSteps.push(argument);
        else nextPipes.push(argument as ServerFunctionPipe);
      }
      return createPortableBuilder(
        contract,
        nextPipes as readonly ServerFunctionPipe[],
        middlewares,
        nextSteps,
      ) as never;
    },
    use(middleware: unknown) {
      throw new Error(refuseUse(contract.id, middleware));
    },
    handler(handler: PortableServerFunctionHandler<Contract, Pipes, unknown>) {
      return createPortableDefinition(
        contract,
        pipes,
        middlewares,
        steps,
        handler as never,
      ) as never;
    },
  } as unknown as PortableServerFunctionBuilder<Contract, Pipes, Middlewares>;
}

/**
 * Aplatit les dépendances des middleware sans perdre l'ordre de déclaration,
 * et sans exécuter deux fois un middleware partagé par deux branches.
 */
function expandSteps(
  steps: readonly PortableStep[],
): readonly ServerChainStep[] {
  const seen = new Set<string>();
  const expanded: ServerChainStep[] = [];
  for (const step of steps) {
    if (isServerLayer(step)) {
      expanded.push(step as unknown as ServerChainStep);
      continue;
    }
    for (const middleware of flattenMiddlewares([step])) {
      if (seen.has(middleware.id)) continue;
      seen.add(middleware.id);
      expanded.push(middleware as unknown as ServerChainStep);
    }
  }
  return expanded;
}

function createPortableDefinition<
  Contract extends ServerFunctionContract<any, any, any>,
  Pipes extends readonly ServerFunctionPipe[],
  Middlewares extends readonly AnyCraftMiddleware[],
  Output,
>(
  contract: Contract,
  pipes: Pipes,
  middlewares: Middlewares,
  steps: readonly PortableStep[],
  handler: PortableServerFunctionHandler<Contract, Pipes, Output, Middlewares>,
  errorExposure?: ServerFunctionDefinition<
    Contract,
    Pipes,
    Output,
    Middlewares
  >['errorExposure'],
): UnexposedServerFunctionDefinition<Contract, Pipes, Output, Middlewares> {
  const chain = expandSteps(steps);
  return {
    kind: 'server-function',
    programMode: 'portable',
    contract,
    pipes,
    middlewares,
    layers: steps.filter(isServerLayer),
    inputSchemas: collectMiddlewareSchemas(contract.input, middlewares),
    clientContextSchemas: collectMiddlewareClientContextSchemas(
      contract.clientContext as CraftSchema | undefined,
      middlewares,
    ),
    handler: handler as never,
    ...(errorExposure === undefined ? {} : { errorExposure }),
    exposeErrors(exposure) {
      return {
        ...createPortableDefinition(
          contract,
          pipes,
          middlewares,
          steps,
          handler,
          exposure,
        ),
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
      const call = (context: MiddlewareContext): Output =>
        handler({
          input: input as never,
          context: context as never,
          clientContext: (clientContext ?? {}) as never,
          resolve: resolve,
          pipes,
          ...(files ? { files } : {}),
        } as never);

      if (chain.length === 0) return call({});
      return runServerChain(
        chain,
        { input, clientContext: clientContext ?? {} },
        call,
        resolve,
      ) as Output;
    },
  };
}
