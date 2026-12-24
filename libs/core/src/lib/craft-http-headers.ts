import { ɵexecuteFactoryIn } from './craft-generator-runtime';
import { ɵIDENTITY_FN_ADAPTER } from './fn-wrapper';
import {
  CraftToken,
  untracked,
  type CraftInjector,
  type Provider,
} from './host/craft-compat';

/** A header left `undefined` or `null` is not sent. */
export type CraftHttpHeaders = Readonly<
  Record<string, string | null | undefined>
>;

/** @internal */
export type ɵCraftHttpHeadersFactory = () => Generator<
  unknown,
  CraftHttpHeaders,
  unknown
>;

export type CraftHttpHeadersConfig<Yielded = unknown> = Readonly<{
  /**
   * The exact origins that receive the headers, such as
   * `https://api.example.com`. No path, no wildcard. A relative URL has the
   * origin of the page.
   */
  origins: readonly [string, ...string[]];
  /**
   * Read synchronously before each request is sent, never tracked: a token
   * that changes does not run a query again.
   */
  headers: () => Generator<Yielded, CraftHttpHeaders, unknown>;
}>;

/**
 * The request was not sent because its common headers could not be computed.
 * The message never holds a header value; `cause` is the original error.
 */
export class CraftHttpHeadersError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'CraftHttpHeadersError';
  }
}

type HeadersEntry = {
  readonly origins: ReadonlySet<string>;
  readonly headers: ɵCraftHttpHeadersFactory;
};

const CRAFT_HTTP_HEADERS = new CraftToken<readonly HeadersEntry[]>(
  'CRAFT_HTTP_HEADERS',
  { factory: () => [], multi: true },
);

/**
 * Adds headers to every `CraftHttpClient` and `CraftBinaryHttpClient` request
 * sent to one of `origins`. Declare it in the application's providers.
 *
 * ```ts
 * provideCraftHttpHeaders({
 *   origins: ['https://api.example.com'],
 *   headers: function* () {
 *     const token = yield* AuthSession.session.token();
 *     return { Authorization: token ? `Bearer ${token}` : undefined };
 *   },
 * })
 * ```
 *
 * - A header written on the request wins, whatever its case. Between two
 *   providers, the last one declared wins.
 * - A request that carries common headers refuses every redirect: following
 *   one could hand them to another origin.
 * - When `headers` throws, the request is not sent and answers an `HttpError`
 *   of status 0 whose `error` is a {@link CraftHttpHeadersError}.
 * - The headers are absent from the HTTP traces, the recorded sessions and the
 *   transfer snapshot.
 */
export function provideCraftHttpHeaders<Yielded>(
  config: CraftHttpHeadersConfig<Yielded>,
): Provider {
  if (config.origins.length === 0) {
    throw new Error('provideCraftHttpHeaders: origins must not be empty.');
  }
  const origins = new Set<string>();
  for (const entry of config.origins) {
    if (!isExactOrigin(entry)) {
      throw new Error(
        `provideCraftHttpHeaders: "${entry}" is not an exact http(s) origin. Write https://api.example.com, without a path, a trailing slash or a wildcard.`,
      );
    }
    origins.add(entry);
  }
  const entry: HeadersEntry = { origins, headers: config.headers };
  return { provide: CRAFT_HTTP_HEADERS, useValue: entry, multi: true };
}

function isExactOrigin(entry: string): boolean {
  if (entry.includes('*')) return false;
  try {
    const url = new URL(entry);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.origin === entry
    );
  } catch {
    return false;
  }
}

/**
 * The origin `fetch` will call, `undefined` when it cannot be known.
 *
 * @internal
 */
export function ɵoriginOf(url: string): string | undefined {
  try {
    return new URL(
      url,
      globalThis.document?.baseURI ?? globalThis.location?.href,
    ).origin;
  } catch {
    return undefined;
  }
}

/**
 * Lowercase names of the headers sent so far. Names only, never a value: a
 * recorder that sees the raw `fetch` leaves them out.
 */
const commonHeaderNames = new Set<string>();

/** @internal */
export function ɵisCraftCommonHttpHeader(name: string): boolean {
  return commonHeaderNames.has(name.toLowerCase());
}

/**
 * The headers `provideCraftHttpHeaders` adds to one request, `undefined` when
 * there are none. Synchronous, like {@link ɵresolveCraftHttpHeaders}.
 *
 * @internal
 */
export function ɵresolveAmbientCraftHttpHeaders(
  injector: CraftInjector,
  url: string,
): Headers | undefined {
  const entries = injector.get<readonly HeadersEntry[]>(CRAFT_HTTP_HEADERS, []);
  if (entries.length === 0) return undefined;
  const origin = ɵoriginOf(url);
  if (origin === undefined) return undefined;

  let result: Headers | undefined;
  for (const entry of entries) {
    if (!entry.origins.has(origin)) continue;
    const headers = ɵresolveCraftHttpHeaders(
      injector,
      'provideCraftHttpHeaders',
      entry.headers,
    );
    if (result === undefined) result = headers;
    else headers?.forEach((value, name) => result?.set(name, value));
  }
  return result;
}

/**
 * The headers a named client adds to one request, `undefined` when there are
 * none. It stays synchronous: the session recorder ignores a Craft request only
 * during the synchronous start of its transport.
 *
 * @internal
 */
export function ɵresolveCraftHttpHeaders(
  injector: CraftInjector,
  clientName: string,
  factory: ɵCraftHttpHeadersFactory,
): Headers | undefined {
  let headers: CraftHttpHeaders;
  try {
    // Without the function adapters: a tracing one would see the result.
    headers = untracked(() =>
      ɵexecuteFactoryIn(
        factory,
        undefined,
        [],
        injector,
        {
          invalidYieldErrorMessage: `${clientName}: headers can only yield* services and reactive values.`,
          multipleAppStartErrorMessage: `${clientName}: headers cannot use onAppStart.`,
          onAppStartNotSupportedErrorMessage: `${clientName}: headers cannot use onAppStart.`,
        },
        ɵIDENTITY_FN_ADAPTER,
      ),
    );
  } catch (cause) {
    throw new CraftHttpHeadersError(
      `${clientName}: headers failed, the request was not sent. See the cause of this error.`,
      cause,
    );
  }

  let result: Headers | undefined;
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || value === null) continue;
    result ??= new Headers();
    try {
      result.set(name, value);
    } catch {
      // The native error quotes the value.
      throw new CraftHttpHeadersError(
        `${clientName}: header "${name}" has an invalid name or value, the request was not sent.`,
      );
    }
    commonHeaderNames.add(name.toLowerCase());
  }
  return result;
}
