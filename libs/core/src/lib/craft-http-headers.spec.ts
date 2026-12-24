import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { vi } from 'vitest';
import {
  craftHttpClient,
  CraftHttpClient,
  response,
  type CraftHttpClientError,
} from './craft-http-client';
import {
  CraftHttpHeadersError,
  provideCraftHttpHeaders,
} from './craft-http-headers';
import {
  provideCraftHttpTrace,
  type CraftHttpTraceContext,
} from './craft-http-trace';
import { provideFnWrapper } from './fn-wrapper';
import { craftEffect } from './craft-effect';
import { craftMethod } from './craft-method';
import { craftExpose } from './craft-primitive-gen';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { signal, type Provider } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { state } from './state';

const API = 'https://api.example.com';

describe('provideCraftHttpHeaders', () => {
  const fetchMock = vi.fn(
    async (_url: string, _init: RequestInit) => new Response('{"ok":true}'),
  );

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function send(
    providers: Provider[],
    url = `${API}/cart`,
    headers?: Record<string, string>,
  ) {
    CraftTestBed.configureTestingModule({ providers });
    const { CommonHeadersApi } = craftService(
      { name: 'CommonHeadersApi', providedIn: 'global' },
      function* () {
        const load = yield* CraftHttpClient.get(() => ({
          url,
          headers,
          success: response<{ ok: boolean }>(),
        }));
        yield* craftExpose('load', load);
      },
    );
    return CraftTestBed.runInCraftContext(() =>
      craftUse(CommonHeadersApi()).load(),
    );
  }

  const sentInit = (call = 0) => fetchMock.mock.calls[call]![1];
  const sent = (call = 0) =>
    Object.fromEntries(sentInit(call).headers as Headers);

  const failureOf = (result: CraftHttpClientError) =>
    result.payload.error as { status: number; error: Error };

  it('leaves the requests of a named client alone', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftHttpHeaders({
          origins: [API],
          headers: function* () {
            return { Authorization: 'Bearer ambient' };
          },
        }),
      ],
    });
    const { PlainHttp } = craftHttpClient({ name: 'PlainHttp', baseUrl: API });
    const { PlainApi } = craftService(
      { name: 'PlainApi', providedIn: 'global' },
      function* () {
        const load = yield* PlainHttp.get(() => ({
          url: '/cart',
          success: response<{ ok: boolean }>(),
        }));
        yield* craftExpose('load', load);
      },
    );
    await CraftTestBed.runInCraftContext(() => craftUse(PlainApi()).load());

    expect(sent()).toEqual({});
  });

  it('adds the headers to a request for a listed origin', async () => {
    await send([
      provideCraftHttpHeaders({
        origins: [API],
        headers: function* () {
          return { 'X-Locale': 'fr', 'X-Absent': undefined, 'X-Null': null };
        },
      }),
    ]);
    expect(sent()).toEqual({ 'x-locale': 'fr' });
    expect(sentInit().redirect).toBe('error');
  });

  it.each([
    ['another host', 'https://evil.example/cart'],
    ['a subdomain', 'https://v2.api.example.com/cart'],
    ['another scheme', 'http://api.example.com/cart'],
    ['another port', 'https://api.example.com:8443/cart'],
    ['the origin as credentials', 'https://api.example.com@evil.example/cart'],
    ['a relative URL without a page', '/assets/fr.json'],
  ])('does not compute the headers for %s', async (_case, url) => {
    const headers = vi.fn(function* () {
      return { 'X-Locale': 'fr' };
    });
    await send([provideCraftHttpHeaders({ origins: [API], headers })], url);
    expect(sent()).toEqual({});
    expect(sentInit()).not.toHaveProperty('redirect');
    expect(headers).not.toHaveBeenCalled();
  });

  it('gives a relative URL the origin of the page', async () => {
    vi.stubGlobal('location', { href: 'https://shop.example/fr/cart' });
    await send(
      [
        provideCraftHttpHeaders({
          origins: ['https://shop.example'],
          headers: function* () {
            return { 'X-Locale': 'fr' };
          },
        }),
      ],
      '/api/cart',
    );
    expect(sent()).toEqual({ 'x-locale': 'fr' });
  });

  it('keeps the header of the request, then the one of the last provider', async () => {
    const common = (headers: Record<string, string>) =>
      provideCraftHttpHeaders({
        origins: [API],
        headers: function* () {
          return headers;
        },
      });
    await send(
      [
        common({ 'X-Locale': 'fr', 'X-Tenant': 'first', 'X-A': 'a' }),
        common({ 'x-tenant': 'last' }),
      ],
      undefined,
      { 'x-locale': 'en' },
    );
    expect(sent()).toEqual({
      'x-a': 'a',
      'x-locale': 'en',
      'x-tenant': 'last',
    });
  });

  it('reads a service again for each request', async () => {
    const { CommonHeadersSession } = craftService(
      { name: 'CommonHeadersSession', providedIn: 'global' },
      function* () {
        yield* state('token', 'one', function* ({ set }) {
          yield* craftMethod('renew', () => set('two'));
        });
      },
    );
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftHttpHeaders({
          origins: [API],
          headers: function* () {
            const token = yield* CommonHeadersSession.token();
            return { Authorization: `Bearer ${token}` };
          },
        }),
      ],
    });
    const { CommonHeadersTwice } = craftService(
      { name: 'CommonHeadersTwice', providedIn: 'global' },
      function* () {
        const load = yield* CraftHttpClient.get(() => ({
          url: API,
          success: response<unknown>(),
        }));
        yield* craftExpose('load', load);
      },
    );
    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(CommonHeadersTwice());
      const session = craftUse(CommonHeadersSession());
      const first = api.load();
      session.token.renew();
      await Promise.all([first, api.load()]);
    });
    expect([sent(0), sent(1)]).toEqual([
      { authorization: 'Bearer one' },
      { authorization: 'Bearer two' },
    ]);
  });

  it('hides the headers from the function wrappers and does not track them', async () => {
    const token = signal('one');
    const returned: unknown[] = [];
    const compute = vi.fn(function* () {
      return { 'X-Token': token() };
    });
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftHttpHeaders({ origins: [API], headers: compute }),
        provideFnWrapper('test', function* (factory, thisArg, args) {
          const result = yield* factory.apply(thisArg, args);
          returned.push(result);
          return result;
        }),
      ],
    });
    const { CommonHeadersEffect } = craftService(
      { name: 'CommonHeadersEffect', providedIn: 'global' },
      function* () {
        const load = yield* CraftHttpClient.get(() => ({
          url: API,
          success: response<unknown>(),
        }));
        yield* craftEffect('send', () => {
          void load();
        });
      },
    );
    CraftTestBed.runInCraftContext(() => craftUse(CommonHeadersEffect()));
    CraftTestBed.flushEffects();
    token.set('two');
    CraftTestBed.flushEffects();
    expect(compute).toHaveBeenCalledOnce();
    expect(returned).not.toContainEqual({ 'X-Token': 'one' });
  });

  it('does not send the request when the headers fail', async () => {
    const cause = new Error('no session');
    const result = (await send([
      provideCraftHttpHeaders({
        origins: [API],
        headers: function* () {
          throw cause;
        },
      }),
    ])) as CraftHttpClientError;
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ _tag: 'HttpError' });
    const { status, error } = failureOf(result);
    expect(status).toBe(0);
    expect(error).toBeInstanceOf(CraftHttpHeadersError);
    expect((error as Error).cause).toBe(cause);
  });

  it('names an invalid header without quoting its value', async () => {
    const result = await send([
      provideCraftHttpHeaders({
        origins: [API],
        headers: function* () {
          return { 'X-Token': 'secret\nvalue' };
        },
      }),
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    const { message } = failureOf(result as CraftHttpClientError).error;
    expect(message).toContain('"X-Token"');
    expect(message).not.toContain('secret');
  });

  it('keeps the headers out of the traces, and does not compute them for a replayed response', async () => {
    const seen: unknown[] = [];
    const headers = vi.fn(function* () {
      return { 'X-Token': 'secret' };
    });
    await send([
      provideCraftHttpHeaders({ origins: [API], headers }),
      provideCraftHttpTrace(async (context: CraftHttpTraceContext) => {
        seen.push(context);
        return { ok: true };
      }),
    ]);
    expect(seen).toHaveLength(1);
    expect(JSON.stringify(seen)).not.toMatch(/secret|x-token/i);
    expect(headers).not.toHaveBeenCalled();
  });

  it.each([
    '*',
    'https://*.example.com',
    'https://api.example.com/',
    'https://api.example.com/v1',
    'api.example.com',
    'ftp://api.example.com',
  ])('refuses the origin %s', (origin) => {
    expect(() =>
      provideCraftHttpHeaders({
        origins: [origin],
        headers: function* () {
          return {};
        },
      }),
    ).toThrow('is not an exact http(s) origin');
  });
});

describe('provideCraftHttpHeaders with a real redirect', () => {
  let api: Server;
  let other: Server;
  const received: unknown[] = [];
  const originOf = (server: Server) =>
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  beforeAll(async () => {
    CraftTestBed.resetTestingModule();
    other = createServer((request, reply) => {
      received.push(request.headers['x-token']);
      reply.end('{}');
    });
    await new Promise<void>((done) => other.listen(0, '127.0.0.1', done));
    api = createServer((_request, reply) => {
      reply.writeHead(302, { location: originOf(other) }).end();
    });
    await new Promise<void>((done) => api.listen(0, '127.0.0.1', done));
  });
  afterAll(() => {
    api.close();
    other.close();
  });

  it('never reaches the other origin', async () => {
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftHttpHeaders({
          origins: [originOf(api)],
          headers: function* () {
            return { 'X-Token': 'secret' };
          },
        }),
      ],
    });
    const { RedirectedApi } = craftService(
      { name: 'RedirectedApi', providedIn: 'global' },
      function* () {
        const load = yield* CraftHttpClient.get(() => ({
          url: originOf(api),
          success: response<unknown>(),
        }));
        yield* craftExpose('load', load);
      },
    );
    const result = await CraftTestBed.runInCraftContext(() =>
      craftUse(RedirectedApi()).load(),
    );
    expect(result).toMatchObject({ _tag: 'HttpError' });
    expect(received).toEqual([]);
  });
});
