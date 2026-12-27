export type CraftHttpRequest = {
  url: string;
  method: string;
  headers?: Readonly<Record<string, string>>;
  /** Added under `headers`, which win. The request then refuses redirects. */
  commonHeaders?: Headers;
  params?: Readonly<Record<string, string | number | boolean | undefined>>;
  body?: unknown;
  /** JSON is the default; raw preserves BodyInit values such as File/Blob. */
  bodyMode?: 'json' | 'raw';
  /** How to read a 2xx body. Absent: text, parsed as JSON when it is JSON. */
  responseType?: CraftHttpResponseType;
  signal?: AbortSignal;
  /** The load the request belongs to: it aborts it as `signal` does. */
  loadSignal?: AbortSignal;
  timeout?: number;
};

export type CraftHttpResponseType = 'blob' | 'arrayBuffer';

export type CraftHttpResponse<T> = {
  status: number;
  body: T;
};

type CraftHttpResponseMetadata = {
  headers: Headers;
  statusText: string;
  url: string;
};

const CRAFT_HTTP_RESPONSE_METADATA = Symbol('craft-http-response-metadata');

export async function craftFetchTransport<T = unknown>(
  request: CraftHttpRequest,
): Promise<CraftHttpResponse<T>> {
  const signals = [request.signal, request.loadSignal].filter(
    (signal) => signal !== undefined,
  );
  const controller =
    request.timeout === undefined && signals.length === 0
      ? undefined
      : new AbortController();
  const releases = signals.map((signal) => {
    const abort = () => controller?.abort(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    return () => signal.removeEventListener('abort', abort);
  });

  const timeoutId =
    request.timeout === undefined
      ? undefined
      : setTimeout(() => controller?.abort(), request.timeout);
  const headers = new Headers(request.headers);
  request.commonHeaders?.forEach((value, name) => {
    if (!headers.has(name)) headers.set(name, value);
  });
  if (
    request.body !== undefined &&
    request.bodyMode !== 'raw' &&
    !headers.has('content-type')
  ) {
    headers.set('content-type', 'application/json');
  }

  try {
    const response = await fetch(
      appendCraftHttpParams(request.url, request.params),
      {
        method: request.method,
        headers,
        body:
          request.body === undefined
            ? undefined
            : request.bodyMode === 'raw'
              ? (request.body as BodyInit)
              : JSON.stringify(request.body),
        signal: controller?.signal,
        // The browser and Node drop `Authorization` on a redirect to another
        // origin, but forward every other header.
        ...(request.commonHeaders ? { redirect: 'error' as const } : {}),
      },
    );
    // An error keeps its parsed body: exception rules read it.
    const binary = response.ok ? request.responseType : undefined;
    const result: CraftHttpResponse<T> = {
      status: response.status,
      body: (binary
        ? await response[binary]()
        : parseCraftHttpBody(await response.text())) as T,
    };

    Object.defineProperty(result, CRAFT_HTTP_RESPONSE_METADATA, {
      value: {
        headers: response.headers,
        statusText: response.statusText,
        url: response.url || request.url,
      } satisfies CraftHttpResponseMetadata,
    });

    return result;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
    for (const release of releases) release();
  }
}

function parseCraftHttpBody(text: string): unknown {
  if (text === '') {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function ɵgetCraftHttpResponseMetadata(
  response: CraftHttpResponse<unknown>,
): CraftHttpResponseMetadata | undefined {
  return (
    response as CraftHttpResponse<unknown> & {
      [CRAFT_HTTP_RESPONSE_METADATA]?: CraftHttpResponseMetadata;
    }
  )[CRAFT_HTTP_RESPONSE_METADATA];
}

function appendCraftHttpParams(
  url: string,
  params: CraftHttpRequest['params'],
): string {
  if (params === undefined) {
    return url;
  }

  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) {
      query.append(name, String(value));
    }
  }

  const serialized = query.toString();
  if (!serialized) {
    return url;
  }

  const hashIndex = url.indexOf('#');
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
  const baseUrl = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const separator = baseUrl.includes('?') ? '&' : '?';

  return `${baseUrl}${separator}${serialized}${hash}`;
}
