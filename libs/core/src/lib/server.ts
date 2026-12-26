import type { ServerFunctionContract } from './server-function-contract';
import {
  requiresClientContext,
  type ServerFunctionErrorPayload,
  type ServerFunctionPublicError,
  type ExposedServerFunctionDefinition,
  type ServerFunctionDefinition,
  type ServerFunctionRuntime,
} from './server-function';
import type { CraftSchema } from './schema-validation';
import { craftHandshakeName } from './craft-handshake';
import { isCraftException } from './craft-exception';
import {
  receiveServerFunctionFiles,
  serverFunctionFilesCapacity,
  ServerFunctionFileError,
  type ServerFunctionFiles,
} from './server-function-files';

export type ServerFunctionServerOptions = {
  readonly runtime?: ServerFunctionRuntime;
  readonly execute?: (value: unknown) => unknown | Promise<unknown>;
  /**
   * Évalue une permission déclarée par `requireServerPermission(...)`.
   *
   * Le registre échoue en fermeture : une server function qui déclare une
   * permission sans que ce contrôle soit configuré est rejetée, plutôt que
   * d'exposer silencieusement une déclaration qui ne vérifie rien.
   */
  readonly checkPermission?: (
    permission: string,
    context: { readonly id: string },
  ) => boolean | Promise<boolean>;
  readonly runtimeOptions?: ServerFunctionRuntimeOptions;
  readonly security?: ServerFunctionSecurityOptions;
  /**
   * Largest request body of one function, in bytes, by function id. The other
   * functions keep `runtimeOptions.maxBodyBytes`.
   *
   * Every id must be one of `functions`, the ones served over HTTP.
   *
   * A function that declares `files` needs no entry: its limit for a
   * `multipart/form-data` call comes from that declaration. An entry here
   * replaces it, higher or lower.
   *
   * A limit above that global one only applies to a call that names its
   * function before the body, with the `x-craft-function-id` header (sent by
   * the Craft transport) or the `craft-function` URL parameter. Its origin,
   * existence and permissions are checked before the body is read, and it takes
   * one of the `uploads` slots.
   */
  readonly bodyLimits?: Readonly<Record<string, number>>;
  /** Applies to the requests whose limit is above the global one. */
  readonly uploads?: ServerFunctionUploadOptions;
};

export type ServerFunctionUploadOptions = Readonly<{
  /** Large requests handled at once, then `503`. Default `4`. */
  readonly maxConcurrent?: number;
  /** Time to receive a large body, then `408`. Default `60_000`. */
  readonly timeoutMs?: number;
}>;

/**
 * Le protocole HTTP des server functions est monté sur des cookies de session
 * dans la quasi-totalité des applications : il doit donc refuser les requêtes
 * déclenchées par un autre site.
 */
export type ServerFunctionSecurityOptions = Readonly<{
  /** Origines autorisées en plus de celle de la requête. */
  readonly allowedOrigins?: readonly string[];
  /**
   * `'strict'` (défaut) refuse toute requête dont l'origine est étrangère et
   * tout corps qui n'est pas déclaré `application/json`. `'off'` ne doit
   * servir qu'à un endpoint sans cookie ni en-tête d'autorisation implicite.
   */
  readonly mode?: 'strict' | 'off';
}>;

export type ServerFunctionRequestContext = Readonly<{
  readonly id: string;
  readonly requestId?: string;
  readonly signal: AbortSignal;
}>;

export type ServerFunctionRuntimeOptions = Readonly<{
  readonly maxBodyBytes?: number;
  readonly maxOutputBytes?: number;
  readonly timeoutMs?: number;
  readonly requestId?: string;
  readonly signal?: AbortSignal;
  readonly onInvoke?: (context: ServerFunctionRequestContext) => void;
}>;

export class ServerFunctionInputError extends Error {
  readonly code = 'CRAFT_SERVER_FUNCTION_INPUT_INVALID';
  readonly id: string;
  readonly issues: readonly { readonly message: string }[];

  constructor(id: string, issues: readonly { readonly message: string }[]) {
    super(
      `CRAFT_SERVER_FUNCTION_INPUT_INVALID: Invalid input for server function "${id}": ${issues
        .map((issue) => issue.message)
        .join(', ')}`,
    );
    this.id = id;
    this.issues = issues;
    this.name = 'ServerFunctionInputError';
  }
}

/**
 * Contexte client refusé. Distinct de `ServerFunctionInputError` à dessein :
 * dans les journaux, une donnée métier invalide et un contexte navigateur
 * invalide ne racontent pas la même histoire.
 */
export class ServerFunctionClientContextError extends Error {
  readonly code = 'CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_INVALID';
  readonly id: string;
  readonly issues: readonly { readonly message: string }[];

  constructor(id: string, issues: readonly { readonly message: string }[]) {
    super(
      `CRAFT_SERVER_FUNCTION_CLIENT_CONTEXT_INVALID: Invalid client context for server function "${id}": ${issues
        .map((issue) => issue.message)
        .join(', ')}`,
    );
    this.id = id;
    this.issues = issues;
    this.name = 'ServerFunctionClientContextError';
  }
}

export class ServerFunctionProtocolError extends Error {
  readonly code = 'CRAFT_SERVER_FUNCTION_PROTOCOL_UNSUPPORTED';

  constructor(version: unknown) {
    super(
      `CRAFT_SERVER_FUNCTION_PROTOCOL_UNSUPPORTED: unsupported server function protocol version ${JSON.stringify(version)}. This registry speaks version 1 (and the version-less legacy format).`,
    );
    this.name = 'ServerFunctionProtocolError';
  }
}

export class ServerFunctionPermissionError extends Error {
  readonly code = 'CRAFT_SERVER_FUNCTION_PERMISSION_DENIED';
  readonly id: string;
  readonly permission: string;

  constructor(id: string, permission: string, reason: string) {
    super(
      `CRAFT_SERVER_FUNCTION_PERMISSION_DENIED: Server function "${id}" requires permission "${permission}": ${reason}`,
    );
    this.id = id;
    this.permission = permission;
    this.name = 'ServerFunctionPermissionError';
  }
}

export class ServerFunctionOutputError extends Error {
  readonly code = 'CRAFT_SERVER_FUNCTION_OUTPUT_INVALID';
  readonly id: string;
  readonly issues: readonly { readonly message: string }[];

  constructor(id: string, issues: readonly { readonly message: string }[]) {
    super(
      `CRAFT_SERVER_FUNCTION_OUTPUT_INVALID: Invalid output for server function "${id}": ${issues
        .map((issue) => issue.message)
        .join(', ')}`,
    );
    this.id = id;
    this.issues = issues;
    this.name = 'ServerFunctionOutputError';
  }
}

export class ServerFunctionNotFoundError extends Error {
  readonly code = 'CRAFT_SERVER_FUNCTION_NOT_FOUND';

  constructor(id: string) {
    super('The requested server function does not exist.');
    this.name = 'ServerFunctionNotFoundError';
  }
}

/** Any definition which chose its error exposure, whatever its contract. */
type AnyExposedServerFunction = ExposedServerFunctionDefinition<any, any, any>;

/** A function `createServer` accepts to serve over HTTP. */
type ClientServerFunctionDefinition = Omit<
  AnyExposedServerFunction,
  // Replaced, not intersected: the `any` contract would absorb the intersection.
  'contract'
> & {
  readonly contract: ServerFunctionContract<any, 'client', any, string, any>;
};

export type Server = {
  /** The functions served over HTTP. */
  readonly functions: readonly AnyExposedServerFunction[];
  readonly invoke: (
    id: string,
    input: unknown,
    /** Contexte brut envoyé par le navigateur, validé avant tout usage. */
    clientContext?: unknown,
    runtimeOptions?: ServerFunctionRuntimeOptions,
  ) => Promise<unknown>;
  readonly handle: (request: Request) => Promise<Response>;
  /**
   * Body limit of this request, from the function it names. Give it to the
   * route that mounts the registry: `maxBodyBytes: registry.bodyLimit`.
   */
  readonly bodyLimit: (request: Request) => number;
};

type Admission =
  | {
      readonly refused: 'overloaded' | 'failed' | ServerFunctionPermissionError;
    }
  | {
      readonly signal: AbortSignal;
      /** Receives the application work, which may outlive the response. */
      readonly onWork: (work: Promise<unknown>) => void;
      readonly done: () => void;
    };

/** What `createServerForms` reuses of a registry, without reading it twice. */
type ServerFormAccess = {
  readonly security: ServerFunctionSecurityOptions | undefined;
  readonly maxBodyBytes: number;
  readonly definition: (id: string) => AnyExposedServerFunction | undefined;
  /** The `bodyLimits` entry of this function. */
  readonly bodyLimit: (id: string) => number | undefined;
  readonly fileLimit: (
    id: string,
  ) => { readonly bytes: number; readonly parts: number } | undefined;
  readonly admit: (
    request: Request,
    definition: AnyExposedServerFunction,
    large: boolean,
  ) => Promise<Admission>;
  readonly run: (
    id: string,
    input: unknown,
    signal: AbortSignal,
    onWork: (work: Promise<unknown>) => void,
  ) => Promise<unknown>;
};

const formAccesses = new WeakMap<Server, ServerFormAccess>();

export function createServer(
  options: ServerFunctionServerOptions & {
    /**
     * Served over HTTP by `handle`, and run by `invoke`. Each one declares
     * `exposure: 'client'`; any other is refused at start-up.
     */
    readonly functions: readonly ClientServerFunctionDefinition[];
    /**
     * Run by `invoke` only, for this process (SSR, jobs, tests): `handle`
     * answers for them as for an unknown id.
     */
    readonly internalFunctions?: readonly AnyExposedServerFunction[];
  },
): Server {
  const byId = new Map<string, AnyExposedServerFunction>();
  for (const definition of [
    ...options.functions,
    ...(options.internalFunctions ?? []),
  ]) {
    if (definition.errorExposure === undefined) {
      throw new Error(
        `Server function "${definition.contract.id}" must call .exposeErrors(...) before it can be registered.`,
      );
    }
    if (byId.has(definition.contract.id)) {
      throw new Error(
        `Duplicate server function id "${definition.contract.id}" in server registry.`,
      );
    }
    byId.set(definition.contract.id, definition);
  }

  const undeclared = options.functions
    .map(({ contract }) => contract as ServerFunctionContract)
    .filter(({ exposure }) => exposure !== 'client')
    .map(({ id }) => `"${id}"`);
  if (undeclared.length > 0) {
    throw new Error(
      `createServer serves \`functions\` over HTTP, and these do not declare exposure: 'client': ${undeclared.join(', ')}. For each one a browser calls, add { exposure: 'client' } to its options, as in serverFunction(id, input, { exposure: 'client' }). Move the others to createServer({ internalFunctions: [...] }), which only invoke() runs.`,
    );
  }
  const served = new Map(
    options.functions.map((definition) => [
      definition.contract.id as string,
      definition as AnyExposedServerFunction,
    ]),
  );

  const maxBodyBytes = options.runtimeOptions?.maxBodyBytes ?? 1_000_000;
  const bodyLimits = new Map<string, number>();
  for (const [id, limit] of Object.entries(options.bodyLimits ?? {})) {
    if (!served.has(id)) {
      throw new Error(
        `bodyLimits names "${id}", which this registry does not serve over HTTP.`,
      );
    }
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError(`bodyLimits["${id}"] must be a positive integer.`);
    }
    bodyLimits.set(id, limit);
  }
  /** Limit of a multipart call, derived from the `files` of its function. */
  const fileLimits = new Map<
    string,
    { readonly bytes: number; readonly parts: number }
  >();
  for (const definition of options.functions) {
    const files = declaredFiles(definition);
    if (!files) continue;
    const { count, bytes } = serverFunctionFilesCapacity(files);
    fileLimits.set(definition.contract.id, {
      bytes:
        bytes +
        Math.min(maxBodyBytes, MULTIPART_JSON_ALLOWANCE) +
        count * MULTIPART_PART_ALLOWANCE,
      // Every file, and the JSON part.
      parts: count + 1,
    });
  }
  const maxUploads = options.uploads?.maxConcurrent ?? 4;
  const uploadTimeoutMs = options.uploads?.timeoutMs ?? 60_000;
  let uploads = 0;

  const bodyLimit = (request: Request): number => {
    const id = announcedFunction(request).id ?? '';
    return (
      bodyLimits.get(id) ??
      (isMultipart(request) ? fileLimits.get(id)?.bytes : undefined) ??
      maxBodyBytes
    );
  };

  const run = async (
    /** What the caller may reach: `served` for HTTP, `byId` in process. */
    registry: typeof byId,
    id: string,
    input: unknown,
    clientContext: unknown,
    runtimeOptions: ServerFunctionRuntimeOptions,
    call: {
      readonly permissionsChecked?: boolean;
      /** Receives the application work, which may outlive the response. */
      readonly onWork?: (work: Promise<unknown>) => void;
    } = {},
  ): Promise<unknown> => {
    const definition = registry.get(id);
    if (!definition) {
      throw new ServerFunctionNotFoundError(id);
    }
    const invocation = createInvocationSignal(runtimeOptions);
    const context: ServerFunctionRequestContext = Object.freeze({
      id,
      ...(runtimeOptions.requestId
        ? { requestId: runtimeOptions.requestId }
        : {}),
      signal: invocation.signal,
    });
    runtimeOptions.onInvoke?.(context);
    try {
      const work = (async () => {
        if (!call.permissionsChecked) {
          await checkServerFunctionPermissions(
            definition,
            options.checkPermission,
          );
        }
        const declared = declaredFiles(definition);
        const received = declared
          ? receiveServerFunctionFiles(declared, input)
          : undefined;
        const invoked = definition.invoke(
          await parseServerFunctionInput(
            definition,
            received ? received.input : input,
          ),
          {
            ...options.runtime,
            signal: invocation.signal,
            ...(runtimeOptions.requestId
              ? { requestId: runtimeOptions.requestId }
              : {}),
          },
          await parseServerFunctionClientContext(definition, clientContext),
          received?.files,
        );
        // Portable definitions keep their opaque program intact until the
        // adapter sees it. Legacy definitions await the handler here.
        const program =
          definition.programMode === 'portable' ? invoked : await invoked;
        const executed = options.execute
          ? await options.execute(program)
          : await program;
        return await parseServerFunctionOutput(definition.contract, executed);
      })();
      call.onWork?.(work);
      return await raceWithAbort(work, invocation.signal);
    } finally {
      invocation.dispose();
    }
  };

  const invoke: Server['invoke'] = (
    id,
    input,
    clientContext,
    runtimeOptions = options.runtimeOptions ?? {},
  ) => run(byId, id, input, clientContext, runtimeOptions);

  /**
   * Admits a call that is named before its body: an upload takes a slot and the
   * upload deadline, and the permissions are checked before anything is read.
   */
  const admit = async (
    request: Request,
    definition: AnyExposedServerFunction,
    large: boolean,
  ): Promise<Admission> => {
    if (large && uploads >= maxUploads) return { refused: 'overloaded' };
    if (large) uploads += 1;
    let work: Promise<unknown> | undefined;
    const release = () => {
      if (large) uploads -= 1;
    };
    const deadline = createInvocationSignal({
      signal: request.signal,
      timeoutMs: large
        ? uploadTimeoutMs
        : (options.runtimeOptions?.timeoutMs ?? 10_000),
    });
    const done = () => {
      deadline.dispose();
      // The slot is held until the application work settles, not only until
      // the response: a timed-out function still holds what it received.
      if (work) void work.then(release, release);
      else release();
    };
    try {
      await raceWithAbort(
        checkServerFunctionPermissions(definition, options.checkPermission),
        deadline.signal,
      );
    } catch (error) {
      done();
      return {
        refused:
          error instanceof ServerFunctionPermissionError ? error : 'failed',
      };
    }
    return {
      signal: deadline.signal,
      onWork: (started) => {
        work = started;
      },
      done,
    };
  };

  const server: Server = {
    functions: options.functions,
    invoke,
    bodyLimit,
    async handle(request) {
      if (request.method !== 'POST') {
        return secureJson(
          { error: { code: 'CRAFT_SERVER_FUNCTION_METHOD_NOT_ALLOWED' } },
          405,
          { allow: 'POST' },
        );
      }
      const announced = announcedFunction(request);
      const multipart = isMultipart(request);
      // Multipart is only read for a function that declares `files`, and that
      // is named before the body. Even with checks off.
      if (multipart && !fileLimits.has(announced.id ?? '')) {
        return refuseUnread(request, unsupportedContentType());
      }
      const rejection = checkServerFunctionRequestOrigin(
        request,
        options.security,
      );
      if (rejection) return refuseUnread(request, rejection);
      if (multipart && multipartBoundary(request) === undefined) {
        return refuseUnread(request, multipartInvalid());
      }

      const limit = bodyLimit(request);
      // An upload takes a slot and the upload deadline, whatever its size.
      const large = multipart || limit > maxBodyBytes;
      // A raised limit and the URL form both name the function up front: what
      // can be refused without the body is refused before reading it.
      const known = large || announced.inUrl;
      if (!known) return respond(request, { limit });

      const definition = served.get(announced.id ?? '');
      if (!definition) {
        return refuseUnread(request, invalidRequest());
      }
      const admission = await admit(request, definition, large);
      if ('refused' in admission) {
        const { refused } = admission;
        return refuseUnread(
          request,
          refused === 'overloaded'
            ? secureJson(
                { error: { code: 'CRAFT_SERVER_FUNCTION_OVERLOADED' } },
                503,
                { 'retry-after': '1' },
              )
            : refused === 'failed'
              ? internalFailure()
              : secureJson({ error: { message: refused.message } }, 403),
        );
      }
      try {
        return await respond(request, {
          limit,
          signal: admission.signal,
          announcedId: definition.contract.id,
          multipart,
          onWork: admission.onWork,
        });
      } finally {
        admission.done();
      }
    },
  };
  formAccesses.set(server, {
    security: options.security,
    maxBodyBytes,
    definition: (id) => served.get(id),
    bodyLimit: (id) => bodyLimits.get(id),
    fileLimit: (id) => fileLimits.get(id),
    admit,
    run: (id, input, signal, onWork) =>
      run(
        served,
        id,
        input,
        undefined,
        { ...options.runtimeOptions, signal },
        { permissionsChecked: true, onWork },
      ),
  });
  return server;

  /** Reads the body of an accepted request and runs the function it names. */
  async function respond(
    request: Request,
    read: {
      readonly limit: number;
      readonly signal?: AbortSignal;
      /** Set once the function was checked before reading. */
      readonly announcedId?: string;
      /** A `multipart/form-data` body, for a function that declares `files`. */
      readonly multipart?: boolean;
      readonly onWork?: (work: Promise<unknown>) => void;
    },
  ): Promise<Response> {
    let body: unknown;
    let bodyBytes = 0;
    let fileParts: MultipartRequest['files'] | undefined;
    try {
      const contentLength = request.headers.get('content-length');
      if (contentLength && Number(contentLength) > read.limit) {
        return refuseUnread(request, bodyTooLarge());
      }
      let text: string;
      if (read.multipart) {
        const declared = fileLimits.get(read.announcedId ?? '');
        const boundary = multipartBoundary(request);
        if (!declared || boundary === undefined) return multipartInvalid();
        const form = await readLimitedForm(
          request,
          boundary,
          {
            bytes: read.limit,
            // Each part opens with a delimiter, and one more closes the body.
            delimiters: declared.parts + MULTIPART_SPARE_PARTS + 1,
          },
          read.signal,
        );
        if (form === BODY_TOO_LARGE) return bodyTooLarge();
        if (form === FRAMING_REFUSED) return multipartInvalid();
        const parts = splitMultipartRequest(form);
        if (!parts) return multipartInvalid();
        text = parts.json;
        fileParts = parts.files;
      } else {
        const received = await readLimitedBody(
          request,
          read.limit,
          read.signal,
        );
        if (received === BODY_TOO_LARGE) return bodyTooLarge();
        text = received;
      }
      bodyBytes = byteLength(text);
      body = JSON.parse(text) as unknown;
    } catch {
      if (read.signal?.aborted) {
        return secureJson(
          { error: { code: 'CRAFT_SERVER_FUNCTION_BODY_TIMEOUT' } },
          408,
        );
      }
      if (read.multipart) return multipartInvalid();
      return secureJson(
        {
          error: {
            code: 'CRAFT_SERVER_FUNCTION_REQUEST_INVALID',
            message: 'Invalid JSON request body.',
          },
        },
        400,
      );
    }
    if (!isRecord(body) || typeof body['id'] !== 'string') {
      return invalidRequest();
    }
    if (read.announcedId !== undefined && body['id'] !== read.announcedId) {
      return invalidRequest();
    }
    // A lower limit cannot be escaped by not naming the function up front.
    // Of a multipart body, this is the JSON part: it keeps the JSON limit.
    const jsonLimit = read.multipart ? maxBodyBytes : read.limit;
    if (bodyBytes > (bodyLimits.get(body['id']) ?? jsonLimit)) {
      return bodyTooLarge();
    }
    try {
      assertSupportedProtocol(body['protocolVersion']);
      const requestId = safeRequestId(request.headers.get('x-request-id'));
      let input = body['input'];
      if (fileParts) {
        const definition = served.get(body['id']);
        const declared = definition && declaredFiles(definition);
        const attached =
          declared && attachFileParts(declared, input, fileParts);
        if (!attached) return multipartInvalid();
        input = attached;
      }
      const result = await run(
        served,
        body['id'],
        input,
        body['context'],
        {
          ...options.runtimeOptions,
          ...(requestId ? { requestId } : {}),
          signal: request.signal,
        },
        {
          permissionsChecked: read.announcedId !== undefined,
          ...(read.onWork ? { onWork: read.onWork } : {}),
        },
      );
      const output = JSON.stringify(result);
      if (
        output !== undefined &&
        byteLength(output) >
          (options.runtimeOptions?.maxOutputBytes ?? 1_000_000)
      ) {
        return secureJson(
          { error: { code: 'CRAFT_SERVER_FUNCTION_OUTPUT_TOO_LARGE' } },
          413,
        );
      }
      return new Response(output ?? 'null', {
        status: 200,
        headers: { ...SECURE_RESPONSE_HEADERS },
      });
    } catch (error) {
      if (error instanceof ServerFunctionNotFoundError) {
        // Une fonction inconnue et un identifiant invalide renvoient la
        // même chose : sinon le catalogue de fonctions s'énumère.
        return invalidRequest();
      }
      if (error instanceof ServerFunctionPermissionError) {
        return secureJson({ error: { message: error.message } }, 403);
      }
      if (
        error instanceof ServerFunctionInputError ||
        error instanceof ServerFunctionClientContextError
      ) {
        return secureJson(
          { error: { message: error.message, issues: error.issues } },
          400,
        );
      }
      if (error instanceof ServerFunctionFileError) {
        return secureJson(
          {
            error: {
              code: error.code,
              message: error.message,
              ...(error.field === undefined ? {} : { field: error.field }),
            },
          },
          error.status,
        );
      }
      if (error instanceof ServerFunctionProtocolError) {
        return secureJson({ error: { message: error.message } }, 400);
      }
      const exposed = exposedFailure(error, served.get(body['id'] as string));
      if (exposed) {
        return secureJson({ error: exposed.error }, exposed.status);
      }
      return internalFailure();
    }
  }
}

/** What an exposed error lets the caller see; `undefined` when it is not one. */
function exposedFailure(
  error: unknown,
  definition: AnyExposedServerFunction | undefined,
):
  | {
      readonly status: number;
      readonly error: Readonly<Record<string, unknown>>;
    }
  | undefined {
  const failure = toServerFunctionFailure(error);
  if (!failure) return undefined;
  const errorExposure = definition?.errorExposure as
    | Readonly<Record<string, (payload: unknown) => ServerFunctionPublicError>>
    | undefined;
  const handler = errorExposure?.[failure._tag];
  if (!handler) return undefined;
  try {
    const mapped = handler(serverFunctionErrorPayload(failure));
    return {
      status: mapped.status ?? serverFunctionFailureStatus(failure),
      error: {
        _tag: failure._tag,
        code: mapped.code,
        message: mapped.message ?? 'The request could not be completed.',
        ...(mapped.payload ?? {}),
      },
    };
  } catch {
    // A faulty public projection must not expose implementation details from
    // the projection itself.
    return undefined;
  }
}

const BODY_TOO_LARGE: unique symbol = Symbol('craft-body-too-large');
const FRAMING_REFUSED: unique symbol = Symbol('multipart framing refused');

/** @internal Shared with `server-form.ts`. */
export const ɵserverForms = {
  accessOf: (server: Server) => formAccesses.get(server),
  exposedFailure,
  multipartBoundary,
  readLimitedBody,
  readLimitedForm,
  refuseUnread,
  declaredFiles,
  BODY_TOO_LARGE,
  FRAMING_REFUSED,
};

/** Room the JSON part of a multipart call takes in the derived limit. */
const MULTIPART_JSON_ALLOWANCE = 65_536;
/**
 * Room for the delimiter and headers of each file part, and the most bytes
 * accepted between a delimiter and the blank line that closes the headers.
 */
const MULTIPART_PART_ALLOWANCE = 4_096;
/**
 * Parts tolerated beyond what `files` allows, so that a file too many is still
 * named as such rather than as an invalid body.
 */
const MULTIPART_SPARE_PARTS = 8;
const MULTIPART_BOUNDARY_PARAMETER = /;\s*boundary=(?:"([^"]*)"|([^\s";]+))/i;
const MULTIPART_BOUNDARY = /^[\w'()+,./:=?-]{1,70}$/;
/** Name of the part that carries what a JSON call carries. */
const MULTIPART_REQUEST_PART = 'craft-request';
const CR = 13;
const LF = 10;

function declaredFiles(definition: {
  readonly contract: object;
}): ServerFunctionFiles | undefined {
  const contract: { readonly files?: ServerFunctionFiles } =
    definition.contract;
  return contract.files;
}

function contentTypeOf(request: Request): string {
  return request.headers.get('content-type') ?? '';
}

function isMultipart(request: Request): boolean {
  return /^\s*multipart\//i.test(contentTypeOf(request));
}

type MultipartRequest = {
  readonly json: string;
  readonly files: readonly (readonly [string, FormDataEntryValue])[];
};

/** Exactly one text part for the request; every other part is a file field. */
function splitMultipartRequest(form: FormData): MultipartRequest | undefined {
  const json: FormDataEntryValue[] = [];
  const files: (readonly [string, FormDataEntryValue])[] = [];
  form.forEach((value, name) => {
    if (name === MULTIPART_REQUEST_PART) json.push(value);
    else files.push([name, value]);
  });
  const [request] = json;
  return json.length === 1 && typeof request === 'string'
    ? { json: request, files }
    : undefined;
}

/**
 * Puts the file parts where an in-process caller puts its files, so that one
 * check applies to both. `undefined` when the input cannot take them.
 */
function attachFileParts(
  declared: ServerFunctionFiles,
  input: unknown,
  parts: MultipartRequest['files'],
): Record<string, unknown> | undefined {
  const fields = input === undefined ? {} : input;
  if (!isRecord(fields) || Array.isArray(fields)) return undefined;
  // A declared file never comes from the JSON part. An empty list is not one:
  // a caller writes there the `multiple` field it has no file for.
  const smuggled = Object.entries(declared).some(([name, field]) => {
    if (!Object.hasOwn(fields, name)) return false;
    const value = fields[name];
    return !(field.multiple && Array.isArray(value) && value.length === 0);
  });
  if (smuggled) return undefined;
  const received = new Map<string, FormDataEntryValue[]>();
  for (const [name, value] of parts) {
    if (!Object.hasOwn(declared, name)) {
      throw new ServerFunctionFileError(
        'CRAFT_SERVER_FUNCTION_FILE_FIELD_UNKNOWN',
      );
    }
    const list = received.get(name);
    if (list) list.push(value);
    else received.set(name, [value]);
  }
  return {
    ...fields,
    ...Object.fromEntries(
      [...received].map(([name, list]) => [
        name,
        list.length === 1 ? list[0] : list,
      ]),
    ),
  };
}

/** The delimiter of a multipart body, `undefined` when it cannot be counted. */
function multipartBoundary(request: Request): string | undefined {
  const found = MULTIPART_BOUNDARY_PARAMETER.exec(contentTypeOf(request));
  const boundary = found?.[1] ?? found?.[2];
  return boundary !== undefined && MULTIPART_BOUNDARY.test(boundary)
    ? boundary
    : undefined;
}

/**
 * Follows the framing of a multipart body across chunks, and answers `false`
 * once it holds too many delimiters or too long a header block.
 *
 * Every delimiter a parser can accept holds `--boundary`, so this never counts
 * fewer parts than it would see. A parser reads headers only after a delimiter
 * followed by CRLF, and ends them at the first CRLF CRLF: a bare LF is an error.
 */
function framingGuard(
  boundary: string,
  maxDelimiters: number,
): (chunk: Uint8Array) => boolean {
  const needle = new TextEncoder().encode(`--${boundary}`);
  // Knuth-Morris-Pratt: how much of the needle a mismatch keeps.
  const kept = new Uint8Array(needle.length);
  for (let index = 1, length = 0; index < needle.length; index += 1) {
    while (length > 0 && needle[index] !== needle[length]) {
      length = kept[length - 1] as number;
    }
    if (needle[index] === needle[length]) length += 1;
    kept[index] = length;
  }
  let matched = 0;
  let count = 0;
  // Bytes read since the delimiter whose headers are open, -1 when none are.
  let header = -1;
  // How much of CRLF CRLF the last of those bytes spell.
  let blank = 0;
  return (chunk) => {
    for (let index = 0; index < chunk.length; index += 1) {
      // Only file content is skipped through: headers are read byte by byte.
      if (matched === 0 && header < 0) {
        index = chunk.indexOf(needle[0] as number, index);
        if (index < 0) break;
      }
      if (header >= 0) {
        header += 1;
        const byte = chunk[index];
        if (byte === (blank % 2 === 0 ? CR : LF)) blank += 1;
        else blank = byte === CR ? 1 : 0;
        // Closed by the blank line, or never opened: no CRLF follows.
        if (blank === 4 || (header <= 2 && blank !== header)) header = -1;
        else if (header >= MULTIPART_PART_ALLOWANCE) return false;
      }
      while (matched > 0 && chunk[index] !== needle[matched]) {
        matched = kept[matched - 1] as number;
      }
      if (chunk[index] === needle[matched]) matched += 1;
      if (matched === needle.length) {
        count += 1;
        matched = kept[matched - 1] as number;
        // A delimiter written inside headers does not give them more room.
        if (header < 0) {
          header = 0;
          blank = 0;
        }
      }
    }
    return count <= maxDelimiters;
  };
}

/**
 * Parses a multipart body while checking its bytes and framing: the parser
 * never receives more than the limits, whatever the sender announced.
 */
async function readLimitedForm(
  request: Request,
  boundary: string,
  limits: { readonly bytes: number; readonly delimiters: number },
  signal: AbortSignal | undefined,
): Promise<FormData | typeof BODY_TOO_LARGE | typeof FRAMING_REFUSED> {
  const reader = request.body?.getReader();
  if (!reader) throw new TypeError('No multipart body.');
  const followsFraming = framingGuard(boundary, limits.delimiters);
  let total = 0;
  let refused: typeof BODY_TOO_LARGE | typeof FRAMING_REFUSED | undefined;
  const counted = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = signal
        ? await raceWithAbort(reader.read(), signal)
        : await reader.read();
      if (done) return controller.close();
      total += value.byteLength;
      if (total > limits.bytes) refused = BODY_TOO_LARGE;
      else if (!followsFraming(value)) refused = FRAMING_REFUSED;
      else return controller.enqueue(value);
      controller.error(new RangeError('Multipart body over its limits.'));
    },
  });
  try {
    // The parser reads the very boundary that was counted.
    return await new Response(counted, {
      headers: {
        'content-type': `multipart/form-data; boundary="${boundary}"`,
      },
    }).formData();
  } catch (error) {
    if (refused) return refused;
    throw error;
  } finally {
    // Not awaited: one branch of a teed body only settles with the other one.
    void reader.cancel().catch(() => undefined);
  }
}

function multipartInvalid(): Response {
  return secureJson(
    {
      error: {
        code: 'CRAFT_SERVER_FUNCTION_MULTIPART_INVALID',
        message: 'Invalid multipart request body.',
      },
    },
    400,
  );
}

/** The function a request names before its body: in the URL, else in the header. */
function announcedFunction(request: Request): {
  readonly id: string | undefined;
  readonly inUrl: boolean;
} {
  const fromUrl = new URL(request.url).searchParams.get('craft-function');
  return fromUrl === null
    ? {
        id: request.headers.get('x-craft-function-id') ?? undefined,
        inUrl: false,
      }
    : { id: fromUrl, inUrl: true };
}

/** Stops the transport from receiving a body that will never be used. */
function refuseUnread(request: Request, response: Response): Response {
  if (request.body && !request.bodyUsed) {
    void request.body.cancel().catch(() => undefined);
  }
  return response;
}

function invalidRequest(): Response {
  return secureJson(
    { error: { code: 'CRAFT_SERVER_FUNCTION_REQUEST_INVALID' } },
    400,
  );
}

function bodyTooLarge(): Response {
  return secureJson(
    { error: { code: 'CRAFT_SERVER_FUNCTION_BODY_TOO_LARGE' } },
    413,
  );
}

function internalFailure(): Response {
  return secureJson(
    {
      error: {
        code: 'CRAFT_SERVER_FUNCTION_INTERNAL',
        message: 'The server function failed.',
      },
    },
    500,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Les réponses du protocole ne doivent jamais être mises en cache ni reniflées :
 * elles transportent des données de session.
 */
const SECURE_RESPONSE_HEADERS: Readonly<Record<string, string>> = Object.freeze(
  {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    vary: 'Origin',
  },
);

function secureJson(
  body: unknown,
  status: number,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...SECURE_RESPONSE_HEADERS, ...headers },
  });
}

/**
 * Lit le corps en le comptant au fil de l'eau. `request.text()` chargerait
 * l'intégralité d'un corps chunké — sans `Content-Length` à contrôler — avant
 * de pouvoir le refuser.
 */
async function readLimitedBody(
  request: Request,
  maxBodyBytes: number,
  signal: AbortSignal | undefined,
): Promise<string | typeof BODY_TOO_LARGE> {
  const body = request.body;
  if (!body || typeof body.getReader !== 'function') {
    const text = await request.text();
    return byteLength(text) > maxBodyBytes ? BODY_TOO_LARGE : text;
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = signal
        ? await raceWithAbort(reader.read(), signal)
        : await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBodyBytes) return BODY_TOO_LARGE;
      chunks.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    // Not awaited: one branch of a teed body only settles with the other one.
    void reader.cancel().catch(() => undefined);
  }
  chunks.push(decoder.decode());
  return chunks.join('');
}

const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/** Un identifiant de corrélation vient du client : il est validé, pas cru. */
function safeRequestId(candidate: string | null): string | undefined {
  return candidate && REQUEST_ID.test(candidate) ? candidate : undefined;
}

/**
 * Refuse les requêtes déclenchées par un autre site. Le transport CraftTS
 * envoie `application/json`, ce qui impose déjà un préflight CORS ; exiger ce
 * type ferme la porte aux « simple requests » d'un formulaire tiers, et la
 * comparaison d'origine ferme celle des appels `fetch` avec identifiants.
 */
function checkServerFunctionRequestOrigin(
  request: Request,
  security: ServerFunctionSecurityOptions | undefined,
): Response | undefined {
  const contentType = contentTypeOf(request);
  // The caller only lets multipart through for a function that takes files.
  const multipart = isMultipart(request);
  if (multipart && !/^\s*multipart\/form-data\s*(?:;|$)/i.test(contentType)) {
    return unsupportedContentType();
  }
  if (security?.mode === 'off') return undefined;
  if (
    !multipart &&
    !/^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i.test(contentType)
  ) {
    return unsupportedContentType();
  }
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') {
    return forbiddenOrigin();
  }
  const origin = request.headers.get('origin');
  // A form post is a "simple request": without either header, nothing says
  // which page sent it.
  if (!origin) return multipart && !site ? forbiddenOrigin() : undefined;
  let requestOrigin: string;
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    return forbiddenOrigin();
  }
  if (
    origin === requestOrigin ||
    (security?.allowedOrigins ?? []).includes(origin)
  ) {
    return undefined;
  }
  return forbiddenOrigin();
}

function unsupportedContentType(): Response {
  return secureJson(
    {
      error: {
        code: 'CRAFT_SERVER_FUNCTION_CONTENT_TYPE_UNSUPPORTED',
        message: 'Server functions only accept application/json requests.',
      },
    },
    415,
  );
}

function forbiddenOrigin(): Response {
  return secureJson(
    {
      error: {
        code: 'CRAFT_SERVER_FUNCTION_ORIGIN_REJECTED',
        message: 'The request origin is not allowed.',
      },
    },
    403,
  );
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function createInvocationSignal(options: ServerFunctionRuntimeOptions): {
  readonly signal: AbortSignal;
  readonly dispose: () => void;
} {
  const controller = new AbortController();
  const abortParent = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) abortParent();
    else options.signal.addEventListener('abort', abortParent, { once: true });
  }
  const timer = setTimeout(
    () =>
      controller.abort(
        new DOMException('Invocation timed out', 'TimeoutError'),
      ),
    options.timeoutMs ?? 10_000,
  );
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abortParent);
    },
  };
}

async function raceWithAbort<T>(
  work: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted)
    throw signal.reason ?? new DOMException('Aborted', 'AbortError');
  let abort: () => void = () => undefined;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () =>
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([work, cancelled]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export type { ServerFunctionContract };

async function checkServerFunctionPermissions(
  definition: ServerFunctionDefinition<any, any, any, any>,
  checkPermission: ServerFunctionServerOptions['checkPermission'],
): Promise<void> {
  const id = definition.contract.id as string;
  for (const pipe of definition.pipes as readonly {
    kind?: string;
    permission?: string;
  }[]) {
    if (pipe.kind !== 'server-permission' || !pipe.permission) continue;
    if (!checkPermission) {
      throw new ServerFunctionPermissionError(
        id,
        pipe.permission,
        'no permission checker is configured on the server registry.',
      );
    }
    if (!(await checkPermission(pipe.permission, { id }))) {
      throw new ServerFunctionPermissionError(id, pipe.permission, 'denied.');
    }
  }
}

/**
 * Standard Schema ne sait pas fusionner deux schémas : on valide donc l'input
 * brut avec chacun d'eux, puis on fusionne les sorties. Un schéma de middleware
 * doit par conséquent ignorer les clés en trop, ce qui est le comportement par
 * défaut d'un `Schema.Struct`.
 */
async function parseServerFunctionInput(
  definition: ServerFunctionDefinition<any, any, any, any>,
  input: unknown,
): Promise<unknown> {
  const contract = definition.contract as ServerFunctionContract;
  const schemas: readonly CraftSchema[] = definition.inputSchemas ?? [
    contract.input,
  ];
  if (schemas.length === 1) {
    return validateInputSchema(contract.id, schemas[0], input);
  }

  const merged: Record<string, unknown> = {};
  for (const schema of schemas) {
    const value = await validateInputSchema(contract.id, schema, input);
    if (!isRecord(value)) {
      throw new Error(
        `CRAFT_SERVER_FUNCTION_INPUT_NOT_MERGEABLE: Server function "${contract.id}" combines several input schemas, so each one must produce an object.`,
      );
    }
    Object.assign(merged, value);
  }
  return merged;
}

async function validateInputSchema(
  id: string,
  schema: CraftSchema,
  input: unknown,
): Promise<unknown> {
  const result = await schema['~standard'].validate(input);
  if (result.issues) {
    throw new ServerFunctionInputError(id, result.issues);
  }
  return result.value;
}

function assertSupportedProtocol(version: unknown): void {
  if (version === undefined || version === 1) return;
  throw new ServerFunctionProtocolError(version);
}

/**
 * Valide le contexte envoyé par le navigateur.
 *
 * Deux canaux, tous deux issus du client et tous deux traités comme non
 * fiables : le schéma `clientContext` du contrat (ce que la chaîne de
 * middleware client publie), et les valeurs de chaque `requireClientDI(...)`.
 * Rien n'est fusionné dans le contexte de confiance produit par les middleware
 * serveur : le résultat vit dans son propre champ, `clientContext`.
 */
async function parseServerFunctionClientContext(
  definition: ServerFunctionDefinition<any, any, any, any>,
  raw: unknown,
): Promise<Record<string, unknown> | undefined> {
  if (!requiresClientContext(definition)) return undefined;
  const id = definition.contract.id as string;
  if (raw === undefined || raw === null) {
    throw new ServerFunctionClientContextError(id, [
      {
        message:
          'the function declares a client context but the request carried none.',
      },
    ]);
  }
  if (!isRecord(raw)) {
    throw new ServerFunctionClientContextError(id, [
      { message: 'the client context must be an object.' },
    ]);
  }

  const validated: Record<string, unknown> = {};
  for (const schema of definition.clientContextSchemas ?? []) {
    const result = await schema['~standard'].validate(raw);
    if (result.issues) {
      // Nommer le handshake fautif quand il y en a un : dans un journal, savoir
      // *quel* accord n'a pas été tenu vaut mieux que la seule liste des clés.
      const handshake = craftHandshakeName(schema);
      throw new ServerFunctionClientContextError(
        id,
        handshake === undefined
          ? result.issues
          : result.issues.map((issue) => ({
              message: `handshake "${handshake}": ${issue.message}`,
            })),
      );
    }
    if (!isRecord(result.value)) {
      throw new ServerFunctionClientContextError(id, [
        { message: 'a client context schema must produce an object.' },
      ]);
    }
    Object.assign(validated, result.value);
  }

  return validated;
}

export type ServerFunctionFailure = {
  readonly _tag: string;
  readonly [key: string]: unknown;
};

/**
 * Sérialise une CraftException en objet transportable.
 */
export function toServerFunctionFailure(
  error: unknown,
): ServerFunctionFailure | undefined {
  if (!isCraftException(error)) return undefined;
  return {
    _tag: error._tag,
    payload: error.payload,
    [error._tag]: error.payload,
  };
}

function serverFunctionFailureStatus(failure: ServerFunctionFailure): number {
  const status =
    failure['status'] ??
    (isRecord(failure['payload']) ? failure['payload']['status'] : undefined);
  return typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
    ? status
    : 422;
}

function serverFunctionErrorPayload(
  failure: ServerFunctionFailure,
): ServerFunctionErrorPayload<ServerFunctionFailure> {
  if ('payload' in failure) {
    return failure[
      'payload'
    ] as ServerFunctionErrorPayload<ServerFunctionFailure>;
  }
  const { _tag: _ignoredTag, ...payload } = failure;
  return payload as ServerFunctionErrorPayload<ServerFunctionFailure>;
}

async function parseServerFunctionOutput(
  contract: ServerFunctionContract,
  output: unknown,
): Promise<unknown> {
  if (!contract.output) return output;
  const result = await contract.output['~standard'].validate(output);
  if (result.issues) {
    throw new ServerFunctionOutputError(contract.id, result.issues);
  }
  return result.value;
}
