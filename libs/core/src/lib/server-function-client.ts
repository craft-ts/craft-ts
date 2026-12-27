import type {
  ServerFunctionContract,
  ServerFunctionContractInput,
  ServerFunctionContractOutput,
} from './server-function-contract';
import type {
  ServerFunctionDefinition,
  ServerFunctionExpectedClientContext,
  ServerFunctionInput,
  ServerFunctionError,
  ServerFunctionSuccess,
} from './server-function';
import type { CraftGenExceptionMarker } from './craft-gen';
import type { AnyCraftException } from './craft-exception';
import {
  collectClientMiddlewareSchemas,
  isCraftClientMiddleware,
  runClientMiddlewareChainAsync,
  validateClientContext,
  type AnyCraftClientMiddleware,
  type ClientMiddlewareContextOf,
} from './client-function-middleware';
import type { UnionToIntersection } from './middleware-schema-shared';

import { inject, CraftInjector } from './host/craft-compat';
import {
  abstract,
  craftService,
  type AbstractServiceApi,
  type CraftServiceProvider,
} from './craft-service';
import { craftUse } from './craft-use';
import { craftException, type CraftExceptionResult } from './craft-exception';
import { ɵexecuteCraftHttpResumeBarrier } from './craft-http-trace';
import { ɵrecordServerFunctionProof } from './behavior-proof-recorder';
import {
  ɵCRAFT_PROMISE_AWAIT_REQUEST_MARKER,
  type RuntimePromiseAwaitRequest,
} from './craft-generator-runtime';
import { TemporalCancelledError } from './temporal-runtime';
import { ɵSERVER_FUNCTION_ID } from './server-form-client';

export type ServerFunctionRequest = {
  readonly id: string;
  readonly input: unknown;
  /**
   * Contexte produit par la chaîne client (middleware `.client(...)` et pipes
   * `requireClientDI(...)`). Absent quand la fonction n'en attend aucun : le
   * format historique `{ id, input }` reste donc valide et inchangé.
   */
  readonly context?: unknown;
  /** Absent = format historique. `1` = requête porteuse d'un contexte client. */
  readonly protocolVersion?: 1;
};

export type ServerFunctionTransport = (
  request: ServerFunctionRequest,
  /**
   * Aborts when the result is no longer wanted: the `query` load that made the
   * call was superseded, cancelled or destroyed. Absent for a call that must
   * not be interrupted, as in a `mutation` or an `asyncProcess`.
   */
  signal?: AbortSignal,
) => unknown | Promise<unknown>;

export type ServerFunctionEndpoint =
  | string
  | URL
  | ((serverFunctionId: string) => string | URL);

export type ServerFunctionFetchTransportOptions = Readonly<{
  endpoint: ServerFunctionEndpoint;
  fetch?: typeof globalThis.fetch;
  headers?: Readonly<Record<string, string>>;
}>;

const serverFunctionTransportService = craftService(
  { name: 'ServerFunctionTransport', providedIn: 'abstract' },
  abstract<ServerFunctionTransport>(),
) as AbstractServiceApi<'ServerFunctionTransport', ServerFunctionTransport>;

export const ServerFunctionTransport: () => Generator<
  unknown,
  ServerFunctionTransport,
  unknown
> = serverFunctionTransportService.ServerFunctionTransport;

export function provideServerFunctionTransport(
  transport: ServerFunctionTransport,
): CraftServiceProvider {
  return serverFunctionTransportService.provideServerFunctionTransport(
    () => transport,
  );
}

export function provideDefaultServerFunctionTransport() {
  return provideServerFunctionTransport(defaultServerFunctionTransport);
}

/**
 * Creates a transport for an embedded endpoint, Worker route or Lambda
 * Function URL. The protocol and typed server-function contract stay the
 * same; only the endpoint resolution changes.
 */
export function createServerFunctionFetchTransport(
  options: ServerFunctionFetchTransportOptions,
): ServerFunctionTransport {
  return (request, signal) => {
    try {
      const endpoint =
        typeof options.endpoint === 'function'
          ? options.endpoint(request.id)
          : options.endpoint;
      return fetchServerFunctionRequest(request, endpoint, signal, options);
    } catch (error) {
      return toServerFunctionHttpError(request, error);
    }
  };
}

export type ServerFunctionHttpError = CraftExceptionResult<
  {
    _tag: 'HttpError';
    scope: 'ServerFunctionClient';
    identifier: string;
  },
  {
    readonly id: string;
    readonly status: number;
    readonly statusText: string;
    readonly body: unknown;
  }
>;

export type ServerFunctionContractClient<
  Contract extends ServerFunctionContract<any, any, any>,
> = (
  input: ServerFunctionContractInput<Contract>,
) => ServerFunctionInvocation<
  ServerFunctionContractOutput<Contract>,
  ServerFunctionHttpError
>;

/**
 * A server call is deliberately a Craft generator rather than a Promise.
 * Resource loaders are the asynchronous boundary that drives this invocation;
 * callers outside an async Craft host cannot accidentally fire-and-forget it.
 */
export type ServerFunctionInvocation<
  Result = unknown,
  Error extends AnyCraftException = never,
> = Generator<
  [Error] extends [never] ? unknown : CraftGenExceptionMarker<Error>,
  Result,
  unknown
>;

/**
 * Échec métier rejoué côté client. Chaque erreur taguée du canal d'erreur
 * serveur devient une `CraftException` du même tag, avec la charge utile
 * d'origine.
 */
export type ServerFunctionClientFailure<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
> =
  ServerFunctionError<Definition> extends infer Failure
    ? Failure extends { readonly _tag: string }
      ? CraftExceptionResult<
          {
            _tag: Failure['_tag'];
            scope: 'ServerFunction';
            identifier: Definition['contract']['id'];
          },
          Failure
        >
      : never
    : never;

export type ServerFunctionClient<
  Definition extends ServerFunctionDefinition<any, any, any, any>,
  ClientOutput = ServerFunctionSuccess<Definition>,
> = (
  input: ServerFunctionInput<Definition>,
) => ServerFunctionInvocation<
  ClientOutput,
  ServerFunctionClientFailure<Definition> | ServerFunctionHttpError
>;

export type ServerFunctionClientError<
  Definition extends ServerFunctionDefinition<any, any, any>,
> = ServerFunctionError<Definition>;

type ServerFunctionId<
  Definition extends ServerFunctionDefinition<any, any, any>,
> = Definition['contract']['id'];

/**
 * Ce qu'on accroche à une façade client pour alimenter le canal `context` :
 * un middleware client composé, ou le rappel d'un `requireClientDI(...)`
 * déclaré côté serveur.
 */
export type ServerFunctionClientAttachment = AnyCraftClientMiddleware;

declare const CLIENT_CONTEXT_ATTACHMENTS: unique symbol;

/**
 * Ce que `craftClientMiddleware(...)` produit : la liste des attaches,
 * plus deux porteurs type-only qui décrivent ce que la chaîne publiera.
 *
 * La composition est terminée par le `.pipe(...)` du builder retourné par
 * `createServerFunctionClient(...)`. Son type de définition est souvent fourni
 * explicitement (`<typeof serverFn>`), tandis que les paramètres de
 * `craftClientMiddleware(...)` restent inférés au site où les middleware sont
 * attachés.
 */
export interface ServerFunctionClientContextAttachments<
  Context,
  Attachments extends
    readonly ServerFunctionClientAttachment[] = readonly ServerFunctionClientAttachment[],
> {
  readonly [CLIENT_CONTEXT_ATTACHMENTS]: true;
  readonly attachments: Attachments;
  /** Porteur covariant : ce que la chaîne publie doit couvrir l'attendu. */
  readonly __clientContext: Context;
}

/**
 * Contexte que les middleware client attachés produisent, toutes clés
 * confondues. L'intersection remplace le fold ordonné : au site d'attache
 * l'ordre ne change pas ce qui doit être couvert, seulement qui gagne en cas
 * de doublon — et un doublon est déjà refusé au runtime.
 */
type AttachedClientContext<
  Attachments extends readonly ServerFunctionClientAttachment[],
> = [Attachments[number]] extends [never]
  ? Record<never, never>
  : UnionToIntersection<
      Attachments[number] extends infer Middleware
        ? Middleware extends AnyCraftClientMiddleware
          ? ClientMiddlewareContextOf<Middleware>
          : never
        : never
    >;

/** Déclare ce que le navigateur enverra à une server function. */
export function craftClientMiddleware<
  const Attachments extends readonly ServerFunctionClientAttachment[],
>(
  ...attachments: Attachments
): ServerFunctionClientContextAttachments<
  AttachedClientContext<Attachments>,
  Attachments
> {
  return Object.freeze({
    attachments,
  }) as unknown as ServerFunctionClientContextAttachments<
    AttachedClientContext<Attachments>,
    Attachments
  >;
}

type ExpectedClientContext<
  Definition extends ServerFunctionDefinition<any, any, any>,
> = ServerFunctionExpectedClientContext<Definition>;

/** Vrai dès que la définition attend un contexte du navigateur. */
type NeedsClientContext<
  Definition extends ServerFunctionDefinition<any, any, any>,
> = [keyof ExpectedClientContext<Definition>] extends [never] ? false : true;

/** Builder retourné avant d'attacher le contexte client requis. */
export type ServerFunctionClientBuilder<
  Definition extends ServerFunctionDefinition<any, any, any>,
> = {
  readonly pipe: (
    clientContext: ServerFunctionClientContextAttachments<
      ExpectedClientContext<Definition>
    >,
  ) => ServerFunctionClient<Definition>;
};

export function createServerFunctionClient<
  Definition extends ServerFunctionDefinition<any, any, any>,
>(
  /**
   * L'identité de la fonction. `craftHandshake('…')` déclaré dans un module
   * partagé est la forme recommandée : les deux côtés passent alors la **même**
   * valeur, donc TypeScript vérifie lui-même l'égalité des ids. `craftUnique('…')`
   * reste accepté pour les familles qui répètent la chaîne des deux côtés.
   */
  id: ServerFunctionId<Definition>,
): NeedsClientContext<Definition> extends true
  ? ServerFunctionClientBuilder<Definition>
  : ServerFunctionClient<Definition>;

export function createServerFunctionClient<
  Contract extends ServerFunctionContract<any, any, any>,
>(contract: Contract): ServerFunctionContractClient<Contract>;
export function createServerFunctionClient<
  Definition extends ServerFunctionDefinition<any, any, any>,
  ClientOutput = ServerFunctionSuccess<Definition>,
>(
  contract: ServerFunctionDefinitionContract<Definition>,
):
  | ServerFunctionClient<Definition, ClientOutput>
  | ServerFunctionClientBuilder<Definition>
  | ServerFunctionContractClient<ServerFunctionContract<any, any, any>> {
  const id = (typeof contract === 'string' ? contract : contract.id) as string;
  const makeClient = (
    attachments: readonly ServerFunctionClientAttachment[],
  ): ServerFunctionClient<Definition, ClientOutput> => {
    const client = ((input: ServerFunctionContractInput<typeof contract>) =>
      invokeServerFunction(id, input, attachments)) as ServerFunctionClient<
      Definition,
      ClientOutput
    >;
    // `formProps` reads it. A form posted without JavaScript runs no client
    // middleware, so a function that needs one has no form.
    if (attachments.length === 0) {
      Object.defineProperty(client, ɵSERVER_FUNCTION_ID, { value: id });
    }
    return client;
  };

  const client = makeClient([]);
  Object.defineProperty(client, 'pipe', {
    value: (attachment: ServerFunctionClientContextAttachments<any>) =>
      makeClient(attachment.attachments),
  });
  return client;
}

function* invokeServerFunction(
  id: string,
  input: unknown,
  attachments: readonly ServerFunctionClientAttachment[],
): ServerFunctionInvocation<unknown> {
  const transport = craftUse(ServerFunctionTransport());
  const middlewares = attachments.filter(isCraftClientMiddleware);

  if (middlewares.length === 0) {
    return yield* awaitServerFunctionRequest(transport, { id, input });
  }

  // The injector must be captured while the invocation is being driven by its
  // resource loader. The middleware chain restores it across every suspension.
  const injector = captureInjector();
  const providedSchemas = collectClientMiddlewareSchemas(middlewares);
  const context = yield* awaitServerFunctionResult(
    runClientMiddlewareChainAsync(middlewares, input, injector),
  );

  yield* awaitServerFunctionResult(
    validateClientContext(id, providedSchemas, context),
  );
  return yield* awaitServerFunctionRequest(transport, {
    id,
    input,
    context,
    protocolVersion: 1,
  });
}

function invokeServerFunctionTransport(
  transport: ServerFunctionTransport,
  request: ServerFunctionRequest,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  try {
    return Promise.resolve(transport(request, signal)).catch((error) =>
      toServerFunctionHttpError(request, error),
    );
  } catch (error) {
    return Promise.resolve(toServerFunctionHttpError(request, error));
  }
}

function invokeServerFunctionRequest(
  transport: ServerFunctionTransport,
  request: ServerFunctionRequest,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  if (signal?.aborted) return Promise.reject(new TemporalCancelledError());
  const next = () => invokeServerFunctionTransport(transport, request, signal);
  const result =
    ɵexecuteCraftHttpResumeBarrier(
      {
        method: 'POST',
        url: '/__server-functions',
        payload: request,
      },
      next,
    ) ?? next();
  return result
    .catch((error) => toServerFunctionHttpError(request, error))
    .then((settled) => {
      // An aborted call proves nothing about the server function.
      if (!signal?.aborted) ɵrecordServerFunctionProof(request.id, settled);
      return settled;
    });
}

function* awaitServerFunctionRequest(
  transport: ServerFunctionTransport,
  request: ServerFunctionRequest,
): Generator<RuntimePromiseAwaitRequest, unknown, unknown> {
  let started: Promise<unknown> | undefined;
  const start = (signal?: AbortSignal) =>
    (started ??= invokeServerFunctionRequest(transport, request, signal));
  return yield {
    [ɵCRAFT_PROMISE_AWAIT_REQUEST_MARKER]: true,
    get value() {
      return start();
    },
    start,
  };
}

function* awaitServerFunctionResult<Result>(
  value: Result | PromiseLike<Result>,
): Generator<RuntimePromiseAwaitRequest, Result, unknown> {
  return (yield {
    [ɵCRAFT_PROMISE_AWAIT_REQUEST_MARKER]: true,
    value: Promise.resolve(value),
  }) as Result;
}

function captureInjector(): CraftInjector {
  try {
    return inject(CraftInjector);
  } catch {
    return CraftInjector.create({ providers: [] });
  }
}

type ServerFunctionDefinitionContract<
  Definition extends ServerFunctionDefinition,
> = Definition['contract'];

async function defaultServerFunctionTransport(
  request: ServerFunctionRequest,
  signal?: AbortSignal,
): Promise<unknown> {
  return fetchServerFunctionRequest(request, '/__server-functions', signal);
}

const isFileValue = (value: unknown): boolean =>
  typeof Blob === 'function' &&
  (value instanceof Blob ||
    (Array.isArray(value) && value.some((item) => item instanceof Blob)));

/**
 * The `multipart/form-data` form of a call whose input holds files: the request
 * without them as a JSON part, then one part per file under its input key.
 * `undefined` when the input holds none, and the call stays JSON.
 */
function multipartBody(request: ServerFunctionRequest): FormData | undefined {
  const { input } = request;
  if (typeof input !== 'object' || input === null) return undefined;
  const entries = Object.entries(input);
  if (!entries.some(([, value]) => isFileValue(value))) return undefined;
  const body = new FormData();
  body.append(
    'craft-request',
    JSON.stringify({
      ...request,
      input: Object.fromEntries(
        entries.filter(([, value]) => !isFileValue(value)),
      ),
    }),
  );
  for (const [name, value] of entries) {
    if (!isFileValue(value)) continue;
    for (const file of [value].flat()) body.append(name, file as Blob);
  }
  return body;
}

async function fetchServerFunctionRequest(
  request: ServerFunctionRequest,
  endpoint: string | URL,
  signal: AbortSignal | undefined,
  options: Pick<ServerFunctionFetchTransportOptions, 'fetch' | 'headers'> = {},
): Promise<unknown> {
  const fetcher = options.fetch ?? globalThis.fetch;
  if (typeof fetcher !== 'function') {
    return craftException(
      {
        _tag: 'HttpError',
        scope: 'ServerFunctionClient',
        identifier: request.id,
      },
      {
        id: request.id,
        status: 0,
        statusText: 'FetchUnavailable',
        body: `No server function transport configured for "${request.id}".`,
      },
    );
  }
  try {
    const multipart = multipartBody(request);
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      // Keep the operation visible to network inspectors when the browser
      // transport cannot expose a Request object's streamed body.
      'x-craft-function-id': request.id,
      // En-tête non « simple » : il force un préflight CORS, donc un site
      // tiers ne peut pas rejouer l'appel avec les cookies de l'utilisateur.
      'x-craft-protocol': '1',
      ...options.headers,
    };
    if (multipart) {
      // Only the platform knows the delimiter it writes: it sets this header.
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === 'content-type') delete headers[name];
      }
    }
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers,
      body: multipart ?? JSON.stringify(request),
      signal,
    });

    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      return toServerFunctionHttpError(request, error, {
        status: response.status,
        statusText: response.statusText,
      });
    }

    if (!response.ok) {
      const failure = readServerFunctionFailure(body);
      if (failure) {
        return craftException(
          {
            _tag: failure._tag,
            scope: 'ServerFunction',
            identifier: request.id,
          },
          failure,
        );
      }
      return toServerFunctionHttpError(request, body, {
        status: response.status,
        statusText: response.statusText,
      });
    }
    return body;
  } catch (error) {
    return toServerFunctionHttpError(request, error);
  }
}

function toServerFunctionHttpError(
  request: ServerFunctionRequest,
  body: unknown,
  response: Pick<
    ServerFunctionHttpError['payload'],
    'status' | 'statusText'
  > = {
    status: 0,
    statusText: 'Unknown Error',
  },
): ServerFunctionHttpError {
  return craftException(
    {
      _tag: 'HttpError',
      scope: 'ServerFunctionClient',
      identifier: request.id,
    },
    {
      id: request.id,
      status: response.status,
      statusText: response.statusText,
      body,
    },
  ) as ServerFunctionHttpError;
}

/** Relit un échec métier tagué sérialisé par le registre serveur. */
export function readServerFunctionFailure(
  body: unknown,
): ({ readonly _tag: string } & Record<string, unknown>) | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const error = (body as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return undefined;
  const tag = (error as { _tag?: unknown })._tag;
  if (typeof tag !== 'string') return undefined;
  return error as { readonly _tag: string } & Record<string, unknown>;
}
