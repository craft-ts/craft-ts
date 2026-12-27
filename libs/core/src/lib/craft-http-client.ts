import type { CraftInjector } from './host/craft-compat';
import {
  craftException,
  type AnyCraftException,
  type CraftExceptionResult,
} from './craft-exception';
import {
  SERVICE_RUNTIME_OVERRIDES,
  SERVICE_YIELD_REQUEST_MARKER,
  type ServiceTrackingMetadata,
  type ServiceYieldRequest,
} from './craft-service';
import type {
  FactoryYields,
  ValidateFactoryScope,
} from './craft-service/service-types';
import type { CraftDecoder } from './craft-codec';
import { ɵBIND_LOAD_SIGNAL } from './craft-generator-runtime';
import {
  ɵresolveCraftHttpHeaders,
  type CraftHttpHeaders,
  type ɵCraftHttpHeadersFactory,
  ɵoriginOf,
} from './craft-http-headers';
import { executeCraftHttpTrace } from './craft-http-trace';
import {
  craftFetchTransport,
  type CraftHttpResponse,
  type CraftHttpResponseType,
  ɵgetCraftHttpResponseMetadata,
} from './host/craft-http';

declare const CRAFT_HTTP_CLIENT_SUCCESS_MARKER: unique symbol;
declare const CRAFT_HTTP_CLIENT_EXCEPTIONS_MARKER: unique symbol;
declare const CRAFT_HTTP_CLIENT_EXCEPTION_TYPE_DEPENDENCIES_MARKER: unique symbol;
declare const CRAFT_HTTP_CLIENT_EXCEPTION_BODY_TYPE_MARKER: unique symbol;
const CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCIES_MARKER = Symbol(
  'craft-http-client-exception-dependencies-marker',
);

const CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCY_REQUEST_MARKER = Symbol(
  'craft-http-client-exception-dependency-request-marker',
);

export type CraftHttpClientParams =
  | URLSearchParams
  | Readonly<Record<string, string | number | boolean | undefined>>;

export type CraftHttpClientJsonOptions = {
  headers?: Readonly<Record<string, string>>;
  params?: CraftHttpClientParams;
  /** Stable, non-secret identity for identical concurrent requests in replay. */
  replayKey?: string;
  signal?: AbortSignal;
  timeout?: number;
};

export type CraftHttpClientJsonRequestOptions<Payload = unknown> =
  CraftHttpClientJsonOptions & {
    payload?: Payload | null;
  };

export type CraftHttpClientErrorResponse = {
  error: unknown;
  headers: Headers;
  status: number;
  statusText: string;
  url: string;
};

export type CraftHttpClientErrorPayload = {
  error: CraftHttpClientErrorResponse;
  method: string;
  url: string;
};

export type CraftHttpClientError = CraftExceptionResult<
  {
    _tag: 'HttpError';
    scope: 'HttpClient';
    identifier?: string;
  },
  CraftHttpClientErrorPayload
>;

export type CraftHttpResponseDecodeErrorPayload = {
  method: string;
  url: string;
  response: unknown;
  error: unknown;
  issues?: unknown;
};

export type HttpResponseDecodeError = CraftExceptionResult<
  {
    _tag: 'HttpResponseDecodeError';
    scope: 'HttpClient';
    identifier?: string;
  },
  CraftHttpResponseDecodeErrorPayload
>;

type CraftHttpClientExceptionDependencyMode = 'read' | 'match';

export type CraftHttpClientBodyExceptionDependency<Body = unknown> = {
  source: 'body';
  mode: 'read';
  readonly [CRAFT_HTTP_CLIENT_EXCEPTION_BODY_TYPE_MARKER]?: Body;
};

export type CraftHttpClientExceptionDependency =
  | {
      source: 'status';
      mode: CraftHttpClientExceptionDependencyMode;
      expected?: number;
    }
  | {
      source: 'code';
      mode: CraftHttpClientExceptionDependencyMode;
      expected?: unknown;
    }
  | {
      source: 'content';
      mode: CraftHttpClientExceptionDependencyMode;
      expected?: string;
    }
  | CraftHttpClientBodyExceptionDependency
  | {
      source: 'header';
      mode: CraftHttpClientExceptionDependencyMode;
      name: string;
      expected?: string;
    };

export type CraftHttpClientExceptionRuleDependencies = {
  ruleIndex: number;
  dependencies: readonly CraftHttpClientExceptionDependency[];
};

export type CraftHttpClientExceptionDependencies =
  readonly CraftHttpClientExceptionRuleDependencies[];
export type CraftHttpClientExceptionDependenciesMetadata = {
  value?: CraftHttpClientExceptionDependencies;
  resolve: () => CraftHttpClientExceptionDependencies;
};

export interface CraftHttpClientExceptionDependencyRequest<
  Dependency extends
    CraftHttpClientExceptionDependency = CraftHttpClientExceptionDependency,
  Result = unknown,
> {
  readonly [CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCY_REQUEST_MARKER]: true;
  readonly dependency: Dependency;
  readonly evaluate: (error: CraftHttpClientErrorResponse) => Result;
  readonly preview: () => Result;
}

export type CraftHttpClientStatusExceptionHelper = {
  (): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'status';
        mode: 'read';
      },
      number
    >,
    number,
    unknown
  >;
  <const Expected extends number>(
    expected: Expected,
  ): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'status';
        mode: 'match';
        expected: Expected;
      },
      Expected | undefined
    >,
    Expected | undefined,
    unknown
  >;
};

export type CraftHttpClientCodeExceptionHelper = {
  (): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'code';
        mode: 'read';
      },
      unknown
    >,
    unknown,
    unknown
  >;
  <const Expected>(expected: Expected): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'code';
        mode: 'match';
        expected: Expected;
      },
      Expected | undefined
    >,
    Expected | undefined,
    unknown
  >;
};

export type CraftHttpClientContentExceptionHelper = {
  (): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'content';
        mode: 'read';
      },
      string | undefined
    >,
    string | undefined,
    unknown
  >;
  <const Expected extends string>(
    expected: Expected,
  ): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'content';
        mode: 'match';
        expected: Expected;
      },
      Expected | undefined
    >,
    Expected | undefined,
    unknown
  >;
};

export type CraftHttpClientHeaderExceptionHelper = {
  <const HeaderName extends string>(
    name: HeaderName,
  ): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'header';
        mode: 'read';
        name: HeaderName;
      },
      string | undefined
    >,
    string | undefined,
    unknown
  >;
  <const HeaderName extends string, const Expected extends string>(
    name: HeaderName,
    expected: Expected,
  ): Generator<
    CraftHttpClientExceptionDependencyRequest<
      {
        source: 'header';
        mode: 'match';
        name: HeaderName;
        expected: Expected;
      },
      Expected | undefined
    >,
    Expected | undefined,
    unknown
  >;
};

type CraftHttpClientExceptionRuleHelpers = Readonly<{
  status: CraftHttpClientStatusExceptionHelper;
  code: CraftHttpClientCodeExceptionHelper;
  content: CraftHttpClientContentExceptionHelper;
  body: <Body = unknown>() => Generator<
    CraftHttpClientExceptionDependencyRequest<
      CraftHttpClientBodyExceptionDependency<Body>,
      Body
    >,
    Body,
    unknown
  >;
  header: CraftHttpClientHeaderExceptionHelper;
}>;

export type CraftHttpClientExceptionRule<
  CustomException extends AnyCraftException = AnyCraftException,
> = (
  helpers: CraftHttpClientExceptionRuleHelpers,
) => Generator<
  CraftHttpClientExceptionDependencyRequest<any, unknown>,
  CustomException | undefined | void,
  unknown
>;

type AttachCraftHttpClientExceptionDependencies<Exception, Dependencies> =
  Exception extends AnyCraftException
    ? Exception & CraftHttpClientExceptionTypeDependencies<Dependencies>
    : never;

/** The dependencies an HTTP client exception carries, at the type level only. */
export type CraftHttpClientExceptionTypeDependencies<Dependencies> = {
  readonly [CRAFT_HTTP_CLIENT_EXCEPTION_TYPE_DEPENDENCIES_MARKER]?: Dependencies;
};

export type ExtractCraftHttpClientExceptionDependencies<Exception> =
  Exception extends {
    readonly [CRAFT_HTTP_CLIENT_EXCEPTION_TYPE_DEPENDENCIES_MARKER]?: infer Dependencies;
  }
    ? Dependencies
    : never;

export type ExtractCraftHttpClientExceptionBodyTypeFromDependency<Dependency> =
  Dependency extends {
    readonly [CRAFT_HTTP_CLIENT_EXCEPTION_BODY_TYPE_MARKER]?: infer Body;
  }
    ? Body
    : never;

export type ExtractCraftHttpClientExceptionBodyType<Exception> =
  ExtractCraftHttpClientExceptionBodyTypeFromDependency<
    Extract<
      ExtractCraftHttpClientExceptionDependencies<Exception>,
      { source: 'body' }
    >
  >;

export type CraftHttpClientSuccessToken<Success> = {
  readonly [CRAFT_HTTP_CLIENT_SUCCESS_MARKER]?: Success;
};

type CraftHttpClientDecodedSuccessToken<Success> =
  CraftHttpClientSuccessToken<Success> & {
    readonly decoder: CraftDecoder<Success>;
  };

type CraftHttpClientBaseConfig = Omit<CraftHttpClientJsonOptions, 'params'> & {
  url: string;
  params?: CraftHttpClientParams;
  success: CraftHttpClientSuccessToken<unknown>;
  exceptions?: readonly CraftHttpClientExceptionRule[];
};

type CraftHttpClientBodyConfig = CraftHttpClientBaseConfig & {
  payload: unknown | null;
};

/** Bodies `JSON.stringify` empties: they reach the server as `{}`. */
type CraftHttpNonJsonBody =
  | FormData
  | Blob
  | ArrayBuffer
  | URLSearchParams
  | ReadableStream;

type CraftHttpNonJsonBodyConfig = CraftHttpClientBaseConfig & {
  payload: CraftHttpNonJsonBody | null | undefined;
};

/** What a JSON method returns for a binary payload: not a request to yield. */
export type CraftHttpPayloadNotJson<
  Reason = 'payload is sent as JSON, so FormData, Blob, ArrayBuffer, URLSearchParams and streams arrive empty: use CraftBinaryHttpClient.put, .post or .patch, or putBinary, postBinary and patchBinary on a named client',
> = { readonly error: Reason };

/**
 * Whether `Value` holds a binary body somewhere. The walk stops after four
 * levels, so that a recursive type ends and the check stays cheap.
 */
type CraftHttpHoldsBinary<
  Value,
  Depth extends readonly unknown[] = [],
> = 0 extends 1 & Value
  ? false
  : Value extends CraftHttpNonJsonBody
    ? true
    : Value extends (...args: never[]) => unknown
      ? false
      : Depth['length'] extends 4
        ? false
        : Value extends readonly (infer Item)[]
          ? CraftHttpHoldsBinary<Item, [...Depth, 0]>
          : Value extends object
            ? {
                [Key in keyof Value]-?: CraftHttpHoldsBinary<
                  Value[Key],
                  [...Depth, 0]
                >;
              }[keyof Value]
            : false;

/**
 * `Call`, made impossible to `yield*` when its JSON payload holds a binary
 * value. An intersection rather than a choice between the two types: while the
 * payload is a type parameter of a helper, the call stays usable.
 */
type CraftHttpJsonPayloadCall<Payload, Call> = Call &
  (true extends CraftHttpHoldsBinary<Payload>
    ? CraftHttpPayloadNotJson & { readonly [Symbol.iterator]: never }
    : unknown);

/**
 * `Call` for the payloads the binary overload catches without being binary
 * (`any`, `null`), else the refusal.
 */
type CraftHttpBinaryPayloadCall<Payload, Call> = 0 extends 1 & Payload
  ? Call
  : [Extract<Payload, CraftHttpNonJsonBody>] extends [never]
    ? Call
    : CraftHttpPayloadNotJson;

type CraftBinaryHttpClientBodyConfig = CraftHttpClientBaseConfig & {
  payload: BodyInit | null;
};

type CraftHttpClientRequestConfig = CraftHttpClientBaseConfig & {
  method: string;
  payload?: unknown | null;
};

type ExtractCraftHttpClientUrl<Config> = Config extends {
  url: infer Url extends string;
}
  ? Url
  : never;

type ExtractCraftHttpClientMethod<Config> = Config extends {
  method: infer Method extends string;
}
  ? Method
  : never;

type ExtractCraftHttpClientSuccess<Config> = Config extends {
  success: CraftHttpClientSuccessToken<infer Success>;
}
  ? Success
  : never;

type ExtractCraftHttpClientResponseDecodeError<Config> = Config extends {
  success: { readonly decoder: CraftDecoder<any> };
}
  ? HttpResponseDecodeError
  : never;

type ExtractCraftHttpClientParams<Config> = Config extends {
  params: infer Params;
}
  ? Params
  : undefined;

type ExtractCraftHttpClientPayload<Config> = Config extends {
  payload: infer Payload;
}
  ? Payload
  : undefined;

type ExtractCraftHttpClientExceptionDependenciesFromYielded<Yielded> =
  Yielded extends CraftHttpClientExceptionDependencyRequest<
    infer Dependency,
    any
  >
    ? Dependency
    : never;

type ExtractCraftHttpClientExceptionFromRule<Rule> = Rule extends (
  ...args: any[]
) => Generator<infer Yielded, infer CustomException, unknown>
  ? AttachCraftHttpClientExceptionDependencies<
      Extract<Exclude<CustomException, undefined | void>, AnyCraftException>,
      ExtractCraftHttpClientExceptionDependenciesFromYielded<Yielded>
    >
  : never;

type ExtractCraftHttpClientExceptions<Config> = Config extends {
  exceptions: ReadonlyArray<infer Rule>;
}
  ? ExtractCraftHttpClientExceptionFromRule<Rule>
  : never;

export type CraftHttpClientResolved<
  Success,
  CustomException extends AnyCraftException = never,
  ResponseDecodeException extends AnyCraftException = never,
> = Success | CustomException | ResponseDecodeException | CraftHttpClientError;

export type CraftHttpClientResult<
  Success,
  CustomException extends AnyCraftException = never,
  ResponseDecodeException extends AnyCraftException = never,
> = Promise<
  CraftHttpClientResolved<Success, CustomException, ResponseDecodeException>
>;

export type CraftHttpRequest<
  Method extends string = string,
  Url extends string = string,
  Success = unknown,
  Params = undefined,
  Payload = undefined,
  CustomException extends AnyCraftException = never,
  ResponseDecodeException extends AnyCraftException = never,
> = (() => CraftHttpClientResult<
  Success,
  CustomException,
  ResponseDecodeException
>) &
  Promise<
    CraftHttpClientResolved<Success, CustomException, ResponseDecodeException>
  > & {
    readonly method: Method;
    readonly url: Url;
    readonly params: Params;
    readonly payload: Payload;
    readonly [CRAFT_HTTP_CLIENT_SUCCESS_MARKER]?: Success;
    readonly [CRAFT_HTTP_CLIENT_EXCEPTIONS_MARKER]?: CustomException;
    readonly [CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCIES_MARKER]?: CraftHttpClientExceptionDependenciesMetadata;
  };

type AnyCraftHttpRequest = CraftHttpRequest<
  string,
  string,
  unknown,
  unknown,
  unknown,
  AnyCraftException
>;

export type CraftHttpTrackedRequest<
  Request extends AnyCraftHttpRequest,
  ClientName extends string = 'CraftHttpClient',
  Yielded = never,
> = ServiceYieldRequest<
  'global',
  Request,
  ServiceTrackingMetadata<
    ClientName,
    'global',
    Request,
    Yielded,
    {
      derivedPropertiesUsed: {
        $self: Request;
      };
      derivedPropertiesExposed: {
        $self: Request;
      };
    },
    never,
    true
  >
>;

export type CraftHttpRequestFromConfig<
  Method extends string,
  Config extends CraftHttpClientBaseConfig,
> = CraftHttpRequest<
  Method,
  ExtractCraftHttpClientUrl<Config>,
  ExtractCraftHttpClientSuccess<Config>,
  ExtractCraftHttpClientParams<Config>,
  ExtractCraftHttpClientPayload<Config>,
  ExtractCraftHttpClientExceptions<Config>,
  ExtractCraftHttpClientResponseDecodeError<Config>
>;

type CraftHttpRequestFromRequestConfig<
  Config extends CraftHttpClientRequestConfig,
> = CraftHttpRequest<
  Uppercase<ExtractCraftHttpClientMethod<Config>>,
  ExtractCraftHttpClientUrl<Config>,
  ExtractCraftHttpClientSuccess<Config>,
  ExtractCraftHttpClientParams<Config>,
  ExtractCraftHttpClientPayload<Config>,
  ExtractCraftHttpClientExceptions<Config>,
  ExtractCraftHttpClientResponseDecodeError<Config>
>;

type CraftHttpClientBuilderHelpers = {
  response: typeof response;
  responseBlob: typeof responseBlob;
  responseArrayBuffer: typeof responseArrayBuffer;
};

/** The URL a named client calls: `baseUrl` in front of a path, else as written. */
type CraftHttpClientFullUrl<
  BaseUrl extends string,
  Url,
> = Url extends `/${string}` ? `${BaseUrl}${Url}` : Url;

type WithFullUrl<BaseUrl extends string, Config> = BaseUrl extends ''
  ? Config
  : Config extends { url: infer Url }
    ? Omit<Config, 'url'> & { url: CraftHttpClientFullUrl<BaseUrl, Url> }
    : Config;

type CraftHttpClientCall<
  Request extends AnyCraftHttpRequest,
  ClientName extends string,
  Yielded,
> = Generator<
  CraftHttpTrackedRequest<Request, ClientName, Yielded>,
  Request,
  unknown
>;

/**
 * The methods of `CraftHttpClient` and of every client made by
 * `craftHttpClient`. `ClientName` is the dependency the caller shows,
 * `Yielded` what the headers of the client read.
 */
export type CraftHttpClientDsl<
  ClientName extends string = 'CraftHttpClient',
  BaseUrl extends string = '',
  Yielded = never,
> = {
  get: <const Config extends CraftHttpClientBaseConfig>(
    build: (helpers: CraftHttpClientBuilderHelpers) => Config,
  ) => CraftHttpClientCall<
    CraftHttpRequestFromConfig<'GET', WithFullUrl<BaseUrl, Config>>,
    ClientName,
    Yielded
  >;
  delete: <const Config extends CraftHttpClientBaseConfig>(
    build: (helpers: CraftHttpClientBuilderHelpers) => Config,
  ) => CraftHttpClientCall<
    CraftHttpRequestFromConfig<'DELETE', WithFullUrl<BaseUrl, Config>>,
    ClientName,
    Yielded
  >;
  post: {
    <const Config extends CraftHttpNonJsonBodyConfig>(
      build: (helpers: CraftHttpClientBuilderHelpers) => Config,
    ): CraftHttpBinaryPayloadCall<
      Config['payload'],
      CraftHttpClientCall<
        CraftHttpRequestFromConfig<'POST', WithFullUrl<BaseUrl, Config>>,
        ClientName,
        Yielded
      >
    >;
    <const Config extends CraftHttpClientBodyConfig>(
      build: (helpers: CraftHttpClientBuilderHelpers) => Config,
    ): CraftHttpJsonPayloadCall<
      Config['payload'],
      CraftHttpClientCall<
        CraftHttpRequestFromConfig<'POST', WithFullUrl<BaseUrl, Config>>,
        ClientName,
        Yielded
      >
    >;
  };
  put: {
    <const Config extends CraftHttpNonJsonBodyConfig>(
      build: (helpers: CraftHttpClientBuilderHelpers) => Config,
    ): CraftHttpBinaryPayloadCall<
      Config['payload'],
      CraftHttpClientCall<
        CraftHttpRequestFromConfig<'PUT', WithFullUrl<BaseUrl, Config>>,
        ClientName,
        Yielded
      >
    >;
    <const Config extends CraftHttpClientBodyConfig>(
      build: (helpers: CraftHttpClientBuilderHelpers) => Config,
    ): CraftHttpJsonPayloadCall<
      Config['payload'],
      CraftHttpClientCall<
        CraftHttpRequestFromConfig<'PUT', WithFullUrl<BaseUrl, Config>>,
        ClientName,
        Yielded
      >
    >;
  };
  patch: {
    <const Config extends CraftHttpNonJsonBodyConfig>(
      build: (helpers: CraftHttpClientBuilderHelpers) => Config,
    ): CraftHttpBinaryPayloadCall<
      Config['payload'],
      CraftHttpClientCall<
        CraftHttpRequestFromConfig<'PATCH', WithFullUrl<BaseUrl, Config>>,
        ClientName,
        Yielded
      >
    >;
    <const Config extends CraftHttpClientBodyConfig>(
      build: (helpers: CraftHttpClientBuilderHelpers) => Config,
    ): CraftHttpJsonPayloadCall<
      Config['payload'],
      CraftHttpClientCall<
        CraftHttpRequestFromConfig<'PATCH', WithFullUrl<BaseUrl, Config>>,
        ClientName,
        Yielded
      >
    >;
  };
  request: <const Config extends CraftHttpClientRequestConfig>(
    build: (helpers: CraftHttpClientBuilderHelpers) => Config,
  ) => CraftHttpJsonPayloadCall<
    Config['payload'],
    CraftHttpClientCall<
      CraftHttpRequestFromRequestConfig<WithFullUrl<BaseUrl, Config>>,
      ClientName,
      Yielded
    >
  >;
};

type CraftBinaryMethod<
  Method extends 'PUT' | 'POST' | 'PATCH',
  ClientName extends string,
  BaseUrl extends string = '',
  Yielded = never,
> = <const Config extends CraftBinaryHttpClientBodyConfig>(
  build: (helpers: CraftHttpClientBuilderHelpers) => Config,
) => CraftHttpClientCall<
  CraftHttpRequestFromConfig<Method, WithFullUrl<BaseUrl, Config>>,
  ClientName,
  Yielded
>;

/** A client made by {@link craftHttpClient}. */
export type CraftNamedHttpClient<
  ClientName extends string,
  BaseUrl extends string,
  Yielded = never,
> = CraftHttpClientDsl<ClientName, BaseUrl, Yielded> & {
  /** `put` whose `payload` goes to `fetch` as is, like `CraftBinaryHttpClient`. */
  putBinary: CraftBinaryMethod<'PUT', ClientName, BaseUrl, Yielded>;
  /** `post` with a raw body. */
  postBinary: CraftBinaryMethod<'POST', ClientName, BaseUrl, Yielded>;
  /** `patch` with a raw body. */
  patchBinary: CraftBinaryMethod<'PATCH', ClientName, BaseUrl, Yielded>;
};

const craftHttpClientBuilderHelpers: CraftHttpClientBuilderHelpers = {
  response,
  responseBlob,
  responseArrayBuffer,
};

/** What a client adds to the requests written on it. */
type CraftHttpClientTarget = {
  readonly clientName: string;
  /** Absent on `CraftHttpClient`, whose URLs are called as written. */
  readonly baseUrl?: string;
  readonly headers?: ɵCraftHttpHeadersFactory;
};

function createCraftHttpClientMethod(
  target: CraftHttpClientTarget,
  method?: string,
  bodyMode: 'json' | 'raw' = 'json',
) {
  return function* (
    build: (
      helpers: CraftHttpClientBuilderHelpers,
    ) => CraftHttpClientBaseConfig & { method?: string },
  ) {
    const config = build(craftHttpClientBuilderHelpers);

    return (yield createCraftHttpClientYieldRequest(
      (injector) =>
        createCraftHttpRequest(
          injector,
          method ?? config.method ?? 'GET',
          config,
          bodyMode,
          target,
        ),
      target.clientName,
    )) as unknown;
  };
}

function createCraftHttpClient<
  ClientName extends string,
  BaseUrl extends string,
  Yielded,
>(
  target: CraftHttpClientTarget,
): CraftNamedHttpClient<ClientName, BaseUrl, Yielded>;
function createCraftHttpClient(target: CraftHttpClientTarget): unknown {
  return {
    get: createCraftHttpClientMethod(target, 'GET'),
    delete: createCraftHttpClientMethod(target, 'DELETE'),
    post: createCraftHttpClientMethod(target, 'POST'),
    put: createCraftHttpClientMethod(target, 'PUT'),
    patch: createCraftHttpClientMethod(target, 'PATCH'),
    request: createCraftHttpClientMethod(target),
    putBinary: createCraftHttpClientMethod(target, 'PUT', 'raw'),
    postBinary: createCraftHttpClientMethod(target, 'POST', 'raw'),
    patchBinary: createCraftHttpClientMethod(target, 'PATCH', 'raw'),
  };
}

export const CraftHttpClient: CraftHttpClientDsl = createCraftHttpClient<
  'CraftHttpClient',
  '',
  never
>({ clientName: 'CraftHttpClient' });

/**
 * Typed raw-body transport for uploads and other non-JSON requests.
 *
 * `CraftHttpClient` serializes `payload` as JSON. This client keeps the same
 * Craft tracking, response decoding, exception rules, and cancellation, but
 * passes `payload` directly to `fetch` as a `BodyInit`.
 */
export const CraftBinaryHttpClient: {
  put: CraftBinaryMethod<'PUT', 'CraftBinaryHttpClient'>;
  post: CraftBinaryMethod<'POST', 'CraftBinaryHttpClient'>;
  patch: CraftBinaryMethod<'PATCH', 'CraftBinaryHttpClient'>;
} = createCraftBinaryHttpClient();

function createCraftBinaryHttpClient() {
  const client = createCraftHttpClient<'CraftBinaryHttpClient', '', never>({
    clientName: 'CraftBinaryHttpClient',
  });
  return {
    put: client.putBinary,
    post: client.postBinary,
    patch: client.patchBinary,
  };
}

type CraftHttpClientHeadersFactory = () => Generator<
  unknown,
  CraftHttpHeaders,
  never
>;

/**
 * Declares an HTTP client for one API: its base URL, and the headers each of
 * its requests carries. A call names the client, so the caller shows that it
 * depends on it, and on every service its headers read.
 *
 * ```ts
 * export const { ShopHttp } = craftHttpClient(
 *   { name: 'ShopHttp', baseUrl: 'https://api.example.com/v1' },
 *   function* () {
 *     const token = yield* AuthSession.session.token();
 *     return { Authorization: token ? `Bearer ${token}` : undefined };
 *   },
 * );
 *
 * yield* ShopHttp.get(({ response }) => ({
 *   url: '/products',
 *   success: response<Product[]>(),
 * }));
 * ```
 *
 * It has the methods, options and exceptions of `CraftHttpClient`, plus
 * `putBinary`, `postBinary` and `patchBinary` for a raw body.
 *
 * - `url` is a path that starts with one `/`, added to `baseUrl`. A complete
 *   URL is accepted on the origin of `baseUrl` only, for a next page announced
 *   by the API. Any other URL is refused: the request is not sent and answers
 *   an `HttpError` of status 0.
 * - The headers are read synchronously before each request is sent, never
 *   tracked: a token that changes does not run a query again.
 * - A header written on the request wins, whatever its case.
 * - A request that carries headers of the client refuses every redirect:
 *   following one could hand them to another origin.
 * - When the headers cannot be computed, the request is not sent and answers
 *   an `HttpError` of status 0 whose `error` is a {@link CraftHttpHeadersError}.
 * - The headers are absent from the HTTP traces, the recorded sessions and the
 *   transfer snapshot.
 */
export function craftHttpClient<
  const Name extends string,
  const BaseUrl extends string,
>(options: {
  name: Name;
  baseUrl: BaseUrl;
}): { [Key in Name]: CraftNamedHttpClient<Name, BaseUrl> };
export function craftHttpClient<
  const Name extends string,
  const BaseUrl extends string,
  Headers extends CraftHttpClientHeadersFactory,
>(
  options: { name: Name; baseUrl: BaseUrl },
  headers: Headers & ValidateFactoryScope<'global', Headers>,
): {
  [Key in Name]: CraftNamedHttpClient<Name, BaseUrl, FactoryYields<Headers>>;
};
export function craftHttpClient(
  options: { name: string; baseUrl: string },
  headers?: ɵCraftHttpHeadersFactory,
): unknown {
  const { name, baseUrl } = options;
  if (!isCraftHttpBaseUrl(baseUrl)) {
    throw new Error(
      `craftHttpClient("${name}"): baseUrl must be an http(s) URL or a path that starts with "/", without a trailing slash, a query, a fragment or credentials.`,
    );
  }
  return {
    [name]: createCraftHttpClient({ clientName: name, baseUrl, headers }),
  };
}

function isCraftHttpBaseUrl(baseUrl: string): boolean {
  if (/[?#\\\s]|\/$/.test(baseUrl)) return false;
  if (baseUrl.startsWith('/')) return !baseUrl.startsWith('//');
  try {
    const { protocol, username, password } = new URL(baseUrl);
    return (
      /^https?:\/\//i.test(baseUrl) &&
      (protocol === 'https:' || protocol === 'http:') &&
      username === '' &&
      password === ''
    );
  } catch {
    return false;
  }
}

/** The URL to call, `undefined` when the client must not send the request. */
function resolveCraftHttpClientUrl(
  target: CraftHttpClientTarget,
  url: string,
): string | undefined {
  const { baseUrl } = target;
  if (baseUrl === undefined) return url;
  // Behind `baseUrl`, a path cannot name another host.
  if (/^\/(?![/\\])/.test(url)) return `${baseUrl}${url}`;
  const origin = /^https?:\/\//i.test(url) ? ɵoriginOf(url) : undefined;
  return origin !== undefined && origin === ɵoriginOf(baseUrl)
    ? url
    : undefined;
}

/**
 * Reads the `rel` targets of a `Link` response header (RFC 8288), the standard
 * way an HTTP API announces the next page.
 *
 * Total on untrusted input: an absent header, a malformed entry or an unknown
 * `rel` never throws — they are left out of the result. When a `rel` appears
 * twice, the first entry wins.
 *
 * @example
 * ```ts
 * decode: (body, { headers }) => ({
 *   items: body as Repo[],
 *   nextUrl: parseLinkHeader(headers.get('Link')).next,
 * }),
 * ```
 */
export function parseLinkHeader(
  header: string | null | undefined,
): Readonly<Record<string, string>> {
  const links: Record<string, string> = {};
  if (!header) {
    return links;
  }

  for (const entry of header.matchAll(/<([^<>]*)>([^<]*)/g)) {
    const target = entry[1].trim();
    const rels = /;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,"]+))/i.exec(entry[2]);
    if (target === '' || rels === null) {
      continue;
    }

    for (const rel of (rels[1] ?? rels[2]).split(/\s+/)) {
      if (rel !== '' && rel !== '__proto__' && !Object.hasOwn(links, rel)) {
        links[rel] = target;
      }
    }
  }

  return links;
}

export function response<Success>(): CraftHttpClientSuccessToken<Success>;
export function response<Success>(
  decoder: CraftDecoder<Success>,
): CraftHttpClientDecodedSuccessToken<Success>;
export function response<Success>(decoder?: CraftDecoder<Success>) {
  return decoder === undefined
    ? (undefined as unknown as CraftHttpClientSuccessToken<Success>)
    : { decoder };
}

type CraftHttpClientBinarySuccessToken<Success> =
  CraftHttpClientSuccessToken<Success> & {
    readonly responseType: CraftHttpResponseType;
  };

/** A successful response read as a `Blob`: a file, an image, a document. */
export function responseBlob(): CraftHttpClientBinarySuccessToken<Blob> {
  return { responseType: 'blob' };
}

/** A successful response read as an `ArrayBuffer`. */
export function responseArrayBuffer(): CraftHttpClientBinarySuccessToken<ArrayBuffer> {
  return { responseType: 'arrayBuffer' };
}

export function getCraftHttpRequestExceptionDependencies(
  request: AnyCraftHttpRequest,
): CraftHttpClientExceptionDependencies {
  const metadata = request[CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCIES_MARKER];

  if (!metadata) {
    return [];
  }

  if (metadata.value === undefined) {
    metadata.value = metadata.resolve();
  }

  return metadata.value;
}

function createCraftHttpClientYieldRequest<
  Request extends AnyCraftHttpRequest,
  ClientName extends string = 'CraftHttpClient',
>(
  factory: (injector: CraftInjector) => Request,
  clientName: ClientName = 'CraftHttpClient' as ClientName,
): CraftHttpTrackedRequest<Request, ClientName> {
  return {
    [SERVICE_YIELD_REQUEST_MARKER]: true,
    name: clientName,
    providedIn: 'global',
    resolve: (injector) => {
      const override = injector.get(SERVICE_RUNTIME_OVERRIDES).get(clientName);

      if (override?.kind === 'useValue') {
        return override.value as Request;
      }

      if (override?.kind === 'instantiate') {
        if (override.instance === undefined) {
          override.instance = factory(injector);
        }

        return override.instance as Request;
      }

      return factory(injector);
    },
  } as CraftHttpTrackedRequest<Request, ClientName>;
}

function createCraftHttpRequest<
  Method extends string,
  Config extends CraftHttpClientBaseConfig,
>(
  injector: CraftInjector,
  method: Method,
  writtenConfig: Config,
  bodyMode: 'json' | 'raw',
  target: CraftHttpClientTarget,
  loadSignal?: AbortSignal,
): CraftHttpRequestFromConfig<Uppercase<Method>, Config> {
  const resolvedUrl = resolveCraftHttpClientUrl(target, writtenConfig.url);
  const config: Config =
    resolvedUrl === undefined || resolvedUrl === writtenConfig.url
      ? writtenConfig
      : { ...writtenConfig, url: resolvedUrl };
  const normalizedMethod = normalizeMethod(method) as Uppercase<Method>;
  const exceptionDependencies =
    createCraftHttpClientExceptionDependenciesMetadata(config.exceptions);
  // A load aborts its reads. The browser could drop a write the server has
  // already processed: only its own `signal` cuts that one.
  const readLoadSignal =
    normalizedMethod === 'GET' || normalizedMethod === 'HEAD'
      ? loadSignal
      : undefined;
  // A request that was cut rejects, so no exception rule or `HttpError` speaks
  // for it. A write left alone answers as usual, to its rules and to traces.
  const throwIfCut = () => {
    if (readLoadSignal || config.signal?.aborted) loadSignal?.throwIfAborted();
  };
  const request = async (): CraftHttpClientResult<
    ExtractCraftHttpClientSuccess<Config>,
    ExtractCraftHttpClientExceptions<Config>,
    ExtractCraftHttpClientResponseDecodeError<Config>
  > => {
    throwIfCut();
    try {
      const resolved = await executeCraftHttpTrace(
        injector,
        {
          method: normalizedMethod,
          url: config.url,
          params: config.params,
          payload: getConfigPayload(config),
          ...(config.replayKey === undefined
            ? {}
            : { replayKey: config.replayKey }),
        },
        async () => {
          try {
            if (resolvedUrl === undefined) {
              throw new Error(
                `${target.clientName}: "${config.url}" is neither a path that starts with one "/" nor a URL of the origin of its baseUrl, the request was not sent.`,
              );
            }
            const response = await craftFetchTransport({
              ...toCraftFetchRequest(normalizedMethod, config, bodyMode),
              loadSignal: readLoadSignal,
              commonHeaders:
                target.headers &&
                ɵresolveCraftHttpHeaders(
                  injector,
                  target.clientName,
                  target.headers,
                ),
            });
            throwIfCut();
            const responseBody = response.body;

            if (response.status < 200 || response.status >= 300) {
              return resolveCraftHttpClientError(
                normalizedMethod,
                config,
                toCraftHttpClientErrorResponse(config.url, response),
              );
            }

            const decoder = (
              config.success as
                | (CraftHttpClientSuccessToken<unknown> & {
                    readonly decoder?: CraftDecoder<unknown>;
                  })
                | undefined
            )?.decoder;
            if (!decoder) {
              return responseBody as ExtractCraftHttpClientSuccess<Config>;
            }

            const metadata = ɵgetCraftHttpResponseMetadata(response);

            try {
              return (await decoder.decode(responseBody, {
                headers: metadata?.headers ?? new Headers(),
                status: response.status,
              })) as ExtractCraftHttpClientSuccess<Config>;
            } catch (error) {
              return toHttpResponseDecodeError(
                normalizedMethod,
                config.url,
                responseBody,
                error,
              ) as ExtractCraftHttpClientResponseDecodeError<Config>;
            }
          } catch (error) {
            throwIfCut();
            return resolveCraftHttpClientError(
              normalizedMethod,
              config,
              normalizeHttpClientError(config.url, error),
            );
          }
        },
      );
      // Whatever its method, nothing is published for an abandoned load.
      loadSignal?.throwIfAborted();
      return resolved;
    } catch (error) {
      loadSignal?.throwIfAborted();
      // Replay trace adapters can supply a recorded transport failure before
      // the live transport callback runs. Normalize it through the same Craft
      // HTTP error path as a real fetch rejection.
      return resolveCraftHttpClientError(
        normalizedMethod,
        config,
        normalizeHttpClientError(config.url, error),
      );
    }
  };

  return Object.defineProperties(request, {
    [ɵBIND_LOAD_SIGNAL]: {
      value: (signal: AbortSignal) =>
        createCraftHttpRequest(
          injector,
          method,
          writtenConfig,
          bodyMode,
          target,
          signal,
        ),
      enumerable: false,
      configurable: false,
    },
    method: {
      value: normalizedMethod,
      enumerable: false,
      configurable: false,
    },
    url: {
      value: config.url,
      enumerable: false,
      configurable: false,
    },
    params: {
      value: config.params as ExtractCraftHttpClientParams<Config>,
      enumerable: false,
      configurable: false,
    },
    payload: {
      value: getConfigPayload(config) as ExtractCraftHttpClientPayload<Config>,
      enumerable: false,
      configurable: false,
    },
    [CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCIES_MARKER]: {
      value: exceptionDependencies,
      enumerable: false,
      configurable: false,
    },
    then: {
      value: function (
        onfulfilled: Parameters<Promise<unknown>['then']>[0],
        onrejected: Parameters<Promise<unknown>['then']>[1],
      ) {
        return request().then(onfulfilled, onrejected);
      },
      enumerable: false,
      configurable: false,
    },
    catch: {
      value: function (onrejected: Parameters<Promise<unknown>['catch']>[0]) {
        return request().catch(onrejected);
      },
      enumerable: false,
      configurable: false,
    },
    finally: {
      value: function (onfinally: Parameters<Promise<unknown>['finally']>[0]) {
        return request().finally(onfinally);
      },
      enumerable: false,
      configurable: false,
    },
    [Symbol.toStringTag]: {
      value: 'Promise',
      enumerable: false,
      configurable: false,
    },
  }) as CraftHttpRequestFromConfig<Uppercase<Method>, Config>;
}

function toCraftFetchRequest(
  method: string,
  config: CraftHttpClientBaseConfig,
  bodyMode: 'json' | 'raw' = 'json',
) {
  const urlSearchParams =
    config.params instanceof URLSearchParams ? config.params : undefined;

  return {
    responseType: (
      config.success as
        | Partial<CraftHttpClientBinarySuccessToken<unknown>>
        | undefined
    )?.responseType,
    url:
      urlSearchParams === undefined
        ? config.url
        : appendCraftHttpClientSearchParams(config.url, urlSearchParams),
    method,
    headers: config.headers,
    params:
      urlSearchParams === undefined
        ? normalizeCraftHttpClientParams(config.params)
        : undefined,
    body: getConfigPayload(config),
    bodyMode,
    signal: config.signal,
    timeout: config.timeout,
  };
}

function appendCraftHttpClientSearchParams(
  url: string,
  params: URLSearchParams,
): string {
  const serialized = params.toString();
  if (!serialized) {
    return url;
  }

  const hashIndex = url.indexOf('#');
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
  const baseUrl = hashIndex === -1 ? url : url.slice(0, hashIndex);

  return `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${serialized}${hash}`;
}

function normalizeCraftHttpClientParams(
  params: CraftHttpClientParams | undefined,
): Record<string, string | number | boolean | undefined> | undefined {
  if (params === undefined) {
    return undefined;
  }

  return params instanceof URLSearchParams ? undefined : { ...params };
}

function getConfigPayload(config: CraftHttpClientBaseConfig): unknown {
  return 'payload' in config ? config.payload : undefined;
}

function normalizeMethod(method: string): string {
  return method.toUpperCase();
}

function collectCraftHttpClientExceptionDependencies(
  rules: readonly CraftHttpClientExceptionRule[] | undefined,
): CraftHttpClientExceptionDependencies {
  if (!rules?.length) {
    return [];
  }

  return rules.map((rule, ruleIndex) => ({
    ruleIndex,
    dependencies: collectCraftHttpClientExceptionRuleDependencies(rule),
  }));
}

function createCraftHttpClientExceptionDependenciesMetadata(
  rules: readonly CraftHttpClientExceptionRule[] | undefined,
): CraftHttpClientExceptionDependenciesMetadata {
  return {
    resolve: () => collectCraftHttpClientExceptionDependencies(rules),
  };
}

function collectCraftHttpClientExceptionRuleDependencies(
  rule: CraftHttpClientExceptionRule,
): readonly CraftHttpClientExceptionDependency[] {
  const dependencies: CraftHttpClientExceptionDependency[] = [];

  executeCraftHttpClientExceptionRule(rule, {
    resolveRequest: (request) => request.preview(),
    onDependency: (dependency) => {
      dependencies.push(dependency);
    },
  });

  return dependencies;
}

function resolveCraftHttpClientError<Config extends CraftHttpClientBaseConfig>(
  method: string,
  config: Config,
  error: CraftHttpClientErrorResponse,
): ExtractCraftHttpClientExceptions<Config> | CraftHttpClientError {
  const customException = resolveCraftHttpClientException(
    config.exceptions,
    error,
  ) as ExtractCraftHttpClientExceptions<Config> | undefined;

  // Installed only by the isolated visual-capture adapter. Observe the actual
  // resolved business exception, never infer it from a mocked HTTP status.
  const captureObserver = (
    globalThis as unknown as {
      __craftVisualException?: (detail: {
        endpoint: string;
        discriminant: string;
      }) => Promise<void> | void;
    }
  ).__craftVisualException;
  if (customException && captureObserver) {
    try {
      void Promise.resolve(
        captureObserver({
          endpoint: `${method} ${config.url}`,
          discriminant: (customException as AnyCraftException)._tag,
        }),
      ).catch(() => undefined);
    } catch {
      /* Observation must not alter HTTP behavior. */
    }
  }
  return customException ?? toCraftHttpClientError(method, config.url, error);
}

function resolveCraftHttpClientException(
  rules: readonly CraftHttpClientExceptionRule[] | undefined,
  error: CraftHttpClientErrorResponse,
): AnyCraftException | undefined {
  if (!rules?.length) {
    return undefined;
  }

  for (const rule of rules) {
    const customException = executeCraftHttpClientExceptionRule(rule, {
      resolveRequest: (request) => request.evaluate(error),
    });

    if (customException) {
      return customException;
    }
  }

  return undefined;
}

function executeCraftHttpClientExceptionRule(
  rule: CraftHttpClientExceptionRule,
  options: {
    resolveRequest: (
      request: CraftHttpClientExceptionDependencyRequest<any, unknown>,
    ) => unknown;
    onDependency?: (dependency: CraftHttpClientExceptionDependency) => void;
  },
): AnyCraftException | undefined {
  const iterator = rule(craftHttpClientExceptionRuleHelpers);
  let current = iterator.next();

  while (!current.done) {
    const yielded = current.value;

    if (isCraftHttpClientExceptionDependencyRequest(yielded)) {
      options.onDependency?.(yielded.dependency);
      current = iterator.next(options.resolveRequest(yielded));
      continue;
    }

    throw new Error(
      'CraftHttpClient exception rules must only yield status, code, content, body or header helpers.',
    );
  }

  return current.value ?? undefined;
}

const craftHttpClientExceptionRuleHelpers: CraftHttpClientExceptionRuleHelpers =
  {
    status: ((expected?: number) =>
      createCraftHttpClientExceptionToken({
        dependency:
          expected === undefined
            ? {
                source: 'status',
                mode: 'read',
              }
            : {
                source: 'status',
                mode: 'match',
                expected,
              },
        evaluate: (error) =>
          expected === undefined
            ? error.status
            : matchHttpClientExceptionValue(error.status, expected),
        preview: () => (expected === undefined ? 400 : expected),
      })) as CraftHttpClientStatusExceptionHelper,
    code: ((expected?: unknown) =>
      createCraftHttpClientExceptionToken({
        dependency:
          expected === undefined
            ? {
                source: 'code',
                mode: 'read',
              }
            : {
                source: 'code',
                mode: 'match',
                expected,
              },
        evaluate: (error) => {
          const code = readCraftHttpClientErrorCode(error);
          return expected === undefined
            ? code
            : matchHttpClientExceptionValue(code, expected);
        },
        preview: () => (expected === undefined ? 'preview-code' : expected),
      })) as CraftHttpClientCodeExceptionHelper,
    content: ((expected?: string) =>
      createCraftHttpClientExceptionToken({
        dependency:
          expected === undefined
            ? {
                source: 'content',
                mode: 'read',
              }
            : {
                source: 'content',
                mode: 'match',
                expected,
              },
        evaluate: (error) => {
          const content = readCraftHttpClientErrorContent(error);
          return expected === undefined
            ? content
            : matchHttpClientExceptionValue(content, expected);
        },
        preview: () =>
          (expected === undefined ? 'preview-content' : expected) as
            | string
            | undefined,
      })) as CraftHttpClientContentExceptionHelper,
    body: <Body = unknown>() =>
      createCraftHttpClientExceptionToken({
        dependency: {
          source: 'body',
          mode: 'read',
        },
        evaluate: (error) => error.error as Body,
        preview: () => craftHttpClientExceptionPreviewValue as Body,
      }),
    header: ((name: string, expected?: string) =>
      createCraftHttpClientExceptionToken({
        dependency:
          expected === undefined
            ? {
                source: 'header',
                mode: 'read',
                name,
              }
            : {
                source: 'header',
                mode: 'match',
                name,
                expected,
              },
        evaluate: (error) => {
          const headerValue = normalizeCraftHttpClientHeaderValue(
            error.headers.get(name),
          );
          return expected === undefined
            ? headerValue
            : matchHttpClientExceptionValue(headerValue, expected);
        },
        preview: () =>
          (expected === undefined ? 'preview-header' : expected) as
            | string
            | undefined,
      })) as CraftHttpClientHeaderExceptionHelper,
  };

const craftHttpClientExceptionPreviewValue: unknown = new Proxy(
  () => craftHttpClientExceptionPreviewValue,
  {
    apply: () => craftHttpClientExceptionPreviewValue,
    get: () => craftHttpClientExceptionPreviewValue,
  },
);

function createCraftHttpClientExceptionToken<Result>(
  request: Omit<
    CraftHttpClientExceptionDependencyRequest<any, Result>,
    typeof CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCY_REQUEST_MARKER
  >,
): Generator<
  CraftHttpClientExceptionDependencyRequest<any, Result>,
  Result,
  unknown
> {
  const dependencyRequest =
    createCraftHttpClientExceptionDependencyRequest(request);

  return (function* () {
    return (yield dependencyRequest) as Result;
  })();
}

function createCraftHttpClientExceptionDependencyRequest<
  Dependency extends CraftHttpClientExceptionDependency,
  Result,
>(
  request: Omit<
    CraftHttpClientExceptionDependencyRequest<Dependency, Result>,
    typeof CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCY_REQUEST_MARKER
  >,
): CraftHttpClientExceptionDependencyRequest<Dependency, Result> {
  return {
    [CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCY_REQUEST_MARKER]: true,
    ...request,
  };
}

function isCraftHttpClientExceptionDependencyRequest(
  value: unknown,
): value is CraftHttpClientExceptionDependencyRequest<any, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    CRAFT_HTTP_CLIENT_EXCEPTION_DEPENDENCY_REQUEST_MARKER in value
  );
}

function matchHttpClientExceptionValue<Value, Expected>(
  value: Value,
  expected: Expected,
): Expected | undefined {
  return Object.is(value, expected) ? expected : undefined;
}

function readCraftHttpClientErrorCode(
  error: CraftHttpClientErrorResponse,
): unknown {
  const payload = error.error;

  return payload && typeof payload === 'object' && 'code' in payload
    ? payload.code
    : undefined;
}

function readCraftHttpClientErrorContent(
  error: CraftHttpClientErrorResponse,
): string | undefined {
  if (typeof error.error === 'string') {
    return error.error;
  }

  if (
    error.error &&
    typeof error.error === 'object' &&
    'message' in error.error &&
    typeof error.error.message === 'string'
  ) {
    return error.error.message;
  }

  return undefined;
}

function normalizeCraftHttpClientHeaderValue(
  value: string | null,
): string | undefined {
  return value ?? undefined;
}

function normalizeHttpClientError(
  url: string,
  error: unknown,
): CraftHttpClientErrorResponse {
  return {
    error,
    headers: new Headers(),
    status: 0,
    statusText: 'Unknown Error',
    url,
  };
}

function toCraftHttpClientErrorResponse(
  url: string,
  response: CraftHttpResponse<unknown>,
): CraftHttpClientErrorResponse {
  const metadata = ɵgetCraftHttpResponseMetadata(response);

  return {
    error: response.body,
    headers: metadata?.headers ?? new Headers(),
    status: response.status,
    statusText: metadata?.statusText ?? '',
    url: metadata?.url ?? url,
  };
}

function toCraftHttpClientError(
  method: string,
  url: string,
  error: CraftHttpClientErrorResponse,
): CraftHttpClientError {
  return craftException(
    {
      _tag: 'HttpError',
      scope: 'HttpClient',
      identifier: `${method} ${url}`,
    },
    {
      error,
      method,
      url,
    },
  );
}

function toHttpResponseDecodeError(
  method: string,
  url: string,
  response: unknown,
  error: unknown,
): HttpResponseDecodeError {
  const issues = extractDecodeIssues(error);

  return craftException(
    {
      _tag: 'HttpResponseDecodeError',
      scope: 'HttpClient',
      identifier: `${method} ${url}`,
    },
    {
      method,
      url,
      response,
      error,
      ...(issues === undefined ? {} : { issues }),
    },
  );
}

function extractDecodeIssues(error: unknown): unknown {
  if (!error || typeof error !== 'object') {
    return undefined;
  }

  if ('issues' in error) {
    return (error as { issues?: unknown }).issues;
  }

  if ('issue' in error && error.issue && typeof error.issue === 'object') {
    return error.issue;
  }

  return undefined;
}
