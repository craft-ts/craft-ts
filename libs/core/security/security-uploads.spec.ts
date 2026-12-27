import { describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/lib/server';
import { serverFunction } from '../src/lib/server-function';
import { createHttpServer } from '../src/lib/http-server';
import type { StandardSchemaV1 } from '../src/lib/standard-schema';

const anySchema: StandardSchemaV1<unknown, unknown> = {
  '~standard': {
    version: 1,
    vendor: 'security-test',
    types: undefined,
    validate: (value) => ({ value }),
  },
};

const silentLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const handled = vi.fn((_input: unknown) => 'stored');

const large = serverFunction('uploads.large', anySchema, { exposure: 'client' })
  .handler(({ input }) => handled(input))
  .exposeErrors({});
const small = serverFunction('uploads.small', anySchema, { exposure: 'client' })
  .handler(() => 'ok')
  .exposeErrors({});
const internal = serverFunction('uploads.internal', anySchema)
  .handler(() => 'internal')
  .exposeErrors({});

const endpoint = 'https://craft.test/__server-functions';

/** A body that records whether anybody started reading it. */
function watchedBody(text: string) {
  const read = vi.fn();
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        read();
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  return { stream, read, cancel };
}

/** A body that never ends until the test says so. */
function openBody() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value;
    },
    cancel,
  });
  return {
    stream,
    cancel,
    finish(text: string) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  };
}

function post(
  body: BodyInit,
  headers: Record<string, string> = {},
  url = endpoint,
): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
    duplex: 'half',
  } as RequestInit);
}

const announce = (id: string) => ({ 'x-craft-function-id': id });

function payload(id: string, size: number): string {
  return JSON.stringify({ id, input: 'x'.repeat(size) });
}

function registry(
  options: Partial<Parameters<typeof createServer>[0]> = {},
): ReturnType<typeof createServer> {
  return createServer({
    functions: [large, small],
    internalFunctions: [internal],
    runtimeOptions: { maxBodyBytes: 100 },
    bodyLimits: { 'uploads.large': 1_000 },
    ...options,
  });
}

describe('server functions: a limit of their own (P2)', () => {
  it('reads an announced function up to its own limit', async () => {
    const response = await registry().handle(
      post(payload('uploads.large', 500), announce('uploads.large')),
    );
    expect(response.status).toBe(200);
  });

  it('takes the identifier from the URL too', async () => {
    const response = await registry().handle(
      post(
        payload('uploads.large', 500),
        {},
        `${endpoint}?craft-function=uploads.large`,
      ),
    );
    expect(response.status).toBe(200);
  });

  it('refuses one byte over that limit, whatever the announced length', async () => {
    const overhead = payload('uploads.large', 0).length;
    for (const contentLength of [undefined, '1']) {
      const response = await registry().handle(
        post(payload('uploads.large', 1_000 - overhead + 1), {
          ...announce('uploads.large'),
          ...(contentLength ? { 'content-length': contentLength } : {}),
        }),
      );
      expect(response.status).toBe(413);
    }
  });

  it('keeps the global limit for every other function', async () => {
    const response = await registry().handle(
      post(payload('uploads.small', 500), announce('uploads.small')),
    );
    expect(response.status).toBe(413);
  });

  it('keeps the global limit for a call that does not announce itself', async () => {
    const response = await registry().handle(
      post(payload('uploads.large', 500)),
    );
    expect(response.status).toBe(413);
  });

  it('does not lend its limit to the function named in the body', async () => {
    const response = await registry().handle(
      post(payload('uploads.small', 500), announce('uploads.large')),
    );
    expect(response.status).toBe(400);
  });

  it('applies a lower limit, announced or not', async () => {
    const server = registry({
      runtimeOptions: { maxBodyBytes: 1_000 },
      bodyLimits: { 'uploads.small': 100 },
    });
    for (const headers of [{}, announce('uploads.small')]) {
      const response = await server.handle(
        post(payload('uploads.small', 500), headers),
      );
      expect(response.status).toBe(413);
    }
  });

  it('refuses a limit for a function it does not serve, or that is not a size', () => {
    expect(() => registry({ bodyLimits: { 'uploads.typo': 10 } })).toThrow(
      'uploads.typo',
    );
    for (const limit of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        registry({ bodyLimits: { 'uploads.large': limit } }),
      ).toThrow('uploads.large');
    }
  });

  it('refuses a limit for an internal function: it has no HTTP body', () => {
    expect(() =>
      registry({ bodyLimits: { 'uploads.internal': 1_000 } }),
    ).toThrow('does not serve over HTTP');
  });

  it('keeps the limit when origin checks are off', async () => {
    const response = await registry({ security: { mode: 'off' } }).handle(
      post(payload('uploads.large', 2_000), announce('uploads.large')),
    );
    expect(response.status).toBe(413);
  });
});

describe('server functions: known before the body is read (P1)', () => {
  it.each([
    ['an unknown function', 'uploads.unknown'],
    ['an internal function', 'uploads.internal'],
  ])('does not read the body for %s', async (_label, id) => {
    const body = watchedBody(payload(id, 500));
    const server = registry({ bodyLimits: {} });
    const response = await server.handle(
      post(body.stream, {}, `${endpoint}?craft-function=${id}`),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: 'CRAFT_SERVER_FUNCTION_REQUEST_INVALID' },
    });
    expect(body.read).not.toHaveBeenCalled();
  });

  it('checks permissions before reading a large body, and only once', async () => {
    const guarded = serverFunction('uploads.guarded', anySchema, {
      exposure: 'client',
    })
      .pipe({ kind: 'server-permission', permission: 'upload' } as never)
      .handler(() => 'ok')
      .exposeErrors({});
    let allowed = false;
    const checkPermission = vi.fn(() => allowed);
    const server = createServer({
      functions: [guarded],
      checkPermission,
      runtimeOptions: { maxBodyBytes: 100 },
      bodyLimits: { 'uploads.guarded': 1_000 },
    });

    const body = watchedBody(payload('uploads.guarded', 500));
    const refused = await server.handle(
      post(body.stream, announce('uploads.guarded')),
    );
    expect(refused.status).toBe(403);
    expect(body.read).not.toHaveBeenCalled();

    allowed = true;
    checkPermission.mockClear();
    const accepted = await server.handle(
      post(payload('uploads.guarded', 500), announce('uploads.guarded')),
    );
    expect(accepted.status).toBe(200);
    expect(checkPermission).toHaveBeenCalledTimes(1);
  });

  it('does not read a large body from a foreign origin', async () => {
    const body = watchedBody(payload('uploads.large', 500));
    const response = await registry().handle(
      post(body.stream, {
        ...announce('uploads.large'),
        origin: 'https://evil.test',
      }),
    );
    expect(response.status).toBe(403);
    expect(body.read).not.toHaveBeenCalled();
  });
});

describe('server functions: large bodies at once (P3)', () => {
  const call = (body: ReadableStream<Uint8Array>) =>
    post(body, announce('uploads.large'));

  it.each([
    ['four by default', undefined, 4],
    ['the configured number', { maxConcurrent: 1 }, 1],
  ])('accepts %s, then answers 503', async (_label, uploads, accepted) => {
    const server = registry({ uploads, security: { mode: 'off' } });
    const bodies = Array.from({ length: accepted }, openBody);
    const pending = bodies.map((body) => server.handle(call(body.stream)));

    const extra = openBody();
    const refused = await server.handle(call(extra.stream));
    expect(refused.status).toBe(503);
    expect(refused.headers.get('retry-after')).toBe('1');

    // An ordinary call takes no upload slot.
    const ordinary = await server.handle(
      post(payload('uploads.small', 1), announce('uploads.small')),
    );
    expect(ordinary.status).toBe(200);

    for (const body of bodies) body.finish(payload('uploads.large', 500));
    for (const response of await Promise.all(pending))
      expect(response.status).toBe(200);
    const next = await server.handle(
      post(payload('uploads.large', 500), announce('uploads.large')),
    );
    expect(next.status).toBe(200);
  });

  it('gives a slow upload a time of its own, then cancels it', async () => {
    const server = registry({ uploads: { maxConcurrent: 1, timeoutMs: 20 } });
    const body = openBody();
    const response = await server.handle(call(body.stream));
    expect(response.status).toBe(408);
    await vi.waitFor(() => expect(body.cancel).toHaveBeenCalled());
    const next = await server.handle(
      post(payload('uploads.large', 500), announce('uploads.large')),
    );
    expect(next.status).toBe(200);
  });

  it('keeps the slot while a timed-out function is still running', async () => {
    let release!: () => void;
    const pending = new Promise<string>((resolve) => {
      release = () => resolve('late');
    });
    const slow = serverFunction('uploads.slow', anySchema, {
      exposure: 'client',
    })
      .handler(() => pending)
      .exposeErrors({});
    const server = createServer({
      functions: [slow],
      runtimeOptions: { maxBodyBytes: 100, timeoutMs: 10 },
      bodyLimits: { 'uploads.slow': 1_000 },
      uploads: { maxConcurrent: 1 },
    });
    const request = () =>
      post(payload('uploads.slow', 500), announce('uploads.slow'));

    expect((await server.handle(request())).status).toBe(500);
    expect((await server.handle(request())).status).toBe(503);
    release();
    await vi.waitFor(async () =>
      expect((await server.handle(request())).status).toBe(200),
    );
  });
});

describe('server functions: multipart (P4)', () => {
  it.each(['strict', 'off'] as const)(
    'refuses multipart for a function that declares no file, mode %s',
    async (mode) => {
      const response = await registry({ security: { mode } }).handle(
        post(payload('uploads.small', 1), {
          'content-type': 'multipart/form-data; boundary=x',
          origin: 'https://craft.test',
        }),
      );
      expect(response.status).toBe(415);
    },
  );
});

describe('HTTP server: routes with a larger limit', () => {
  const user = vi.fn(async (request: Request) =>
    request.headers.get('authorization') ? { id: 'ada' } : undefined,
  );

  function application(options: { uploads?: object; csrf?: 'off' } = {}) {
    return createHttpServer({
      logger: silentLogger,
      maxBodyBytes: 100,
      user,
      ...options,
      routes: [
        {
          method: 'POST',
          path: '/upload',
          auth: 'required',
          maxBodyBytes: 1_000,
          handler: async (request) =>
            new Response(String((await request.text()).length)),
        },
        { method: 'POST', path: '/plain', handler: () => new Response('ok') },
      ],
    });
  }

  const upload = (
    body: BodyInit,
    headers: Record<string, string> = {},
    path = '/upload',
  ) =>
    post(
      body,
      { authorization: 'Bearer ada', ...headers },
      `https://app.test${path}`,
    );

  it('raises the limit for that route alone', async () => {
    const server = application();
    const accepted = await server.handle(upload('x'.repeat(500)));
    expect(accepted.status).toBe(200);
    expect(await accepted.text()).toBe('500');
    expect((await server.handle(upload('x'.repeat(1_001)))).status).toBe(413);
    expect(
      (await server.handle(upload('x'.repeat(500), {}, '/plain'))).status,
    ).toBe(413);
  });

  it('refuses an anonymous caller without reading the body', async () => {
    const body = watchedBody('x'.repeat(500));
    const response = await application().handle(
      post(body.stream, {}, 'https://app.test/upload'),
    );
    expect(response.status).toBe(401);
    expect(body.read).not.toHaveBeenCalled();
  });

  it('resolves the identity without giving it the body', async () => {
    user.mockClear();
    await application().handle(upload('x'.repeat(500)));
    expect(user.mock.calls[0]?.[0].body).toBeNull();
    expect(user.mock.calls[0]?.[0].headers.get('authorization')).toBe(
      'Bearer ada',
    );
  });

  it.each(['multipart/form-data; boundary=x', 'application/octet-stream'])(
    'refuses %s without Origin nor Sec-Fetch-Site',
    async (contentType) => {
      const body = watchedBody('x');
      const response = await application().handle(
        upload(body.stream, { 'content-type': contentType }),
      );
      expect(response.status).toBe(403);
      expect(body.read).not.toHaveBeenCalled();
      const trustedHeaders: Record<string, string>[] = [
        { origin: 'https://app.test' },
        { 'sec-fetch-site': 'same-origin' },
      ];
      for (const headers of trustedHeaders) {
        const trusted = await application().handle(
          upload('x', { 'content-type': contentType, ...headers }),
        );
        expect(trusted.status).toBe(200);
      }
      const optedOut = await application({ csrf: 'off' }).handle(
        upload('x', { 'content-type': contentType }),
      );
      expect(optedOut.status).toBe(200);
    },
  );

  it.each(['null', 'https://evil.test'])(
    'refuses the origin %s',
    async (origin) => {
      const response = await application().handle(upload('x', { origin }));
      expect(response.status).toBe(403);
    },
  );

  it('bounds simultaneous uploads, without counting other requests', async () => {
    const server = application({ uploads: { maxConcurrent: 1 } });
    const body = openBody();
    const pending = server.handle(upload(body.stream));
    expect((await server.handle(upload('x'.repeat(500)))).status).toBe(503);
    expect((await server.handle(upload('x', {}, '/plain'))).status).toBe(200);
    body.finish('x'.repeat(500));
    expect((await pending).status).toBe(200);
    expect((await server.handle(upload('x'.repeat(500)))).status).toBe(200);
  });

  it('gives uploads their own duration', async () => {
    const server = createHttpServer({
      logger: silentLogger,
      timeoutMs: 5_000,
      maxBodyBytes: 100,
      uploads: { timeoutMs: 20 },
      routes: [
        {
          method: 'POST',
          path: '/upload',
          maxBodyBytes: 1_000,
          handler: () => new Response('ok'),
        },
      ],
    });
    const body = openBody();
    const response = await server.handle(
      post(body.stream, {}, 'https://app.test/upload'),
    );
    expect(response.status).toBe(504);
    await vi.waitFor(() => expect(body.cancel).toHaveBeenCalled());
  });

  it('takes the limit of each call from the registry it mounts', async () => {
    const functions = registry();
    const server = createHttpServer({
      logger: silentLogger,
      maxBodyBytes: 100,
      uploads: { maxConcurrent: 1 },
      routes: [
        {
          method: 'POST',
          path: '/__server-functions',
          maxBodyBytes: (request) => functions.bodyLimit(request),
          handler: (request) => functions.handle(request),
        },
      ],
    });
    const body = openBody();
    const pending = server.handle(post(body.stream, announce('uploads.large')));
    // Calls to the same path that need no upload slot keep going through.
    const ordinary = await server.handle(
      post(payload('uploads.small', 1), announce('uploads.small')),
    );
    expect(ordinary.status).toBe(200);
    body.finish(payload('uploads.large', 500));
    expect((await pending).status).toBe(200);
    expect(
      (
        await server.handle(
          post(payload('uploads.small', 500), announce('uploads.small')),
        )
      ).status,
    ).toBe(413);
  });
});
