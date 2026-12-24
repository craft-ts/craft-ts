import { ɵexecuteFactoryIn } from './craft-generator-runtime';
import { ɵIDENTITY_FN_ADAPTER } from './fn-wrapper';
import { untracked, type CraftInjector } from './host/craft-compat';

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

/**
 * The request was not sent because the headers of its client could not be computed.
 * The message never holds a header value; `cause` is the original error.
 */
export class CraftHttpHeadersError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'CraftHttpHeadersError';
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
