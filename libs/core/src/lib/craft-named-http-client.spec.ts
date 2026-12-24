import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { vi } from 'vitest';
import {
  CraftHttpClient,
  craftHttpClient,
  response,
  type CraftHttpClientError,
} from './craft-http-client';
import { CraftHttpHeadersError } from './craft-http-headers';
import {
  provideCraftHttpTrace,
  type CraftHttpTraceContext,
} from './craft-http-trace';
import { craftEffect } from './craft-effect';
import { craftMethod } from './craft-method';
import { craftExpose } from './craft-primitive-gen';
import { craftService } from './craft-service';
import { craftUse } from './craft-use';
import { provideFnWrapper } from './fn-wrapper';
import { signal, type Provider } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { state } from './state';

const API = 'https://api.example.com';

describe('craftHttpClient', () => {
  const fetchMock = vi.fn(
    async (_url: string, _init: RequestInit) => new Response('{"ok":true}'),
  );

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const sentInit = (call = 0) => fetchMock.mock.calls[call]![1];
  const sentUrl = (call = 0) => fetchMock.mock.calls[call]![0];
  const sent = (call = 0) =>
    Object.fromEntries(sentInit(call).headers as Headers);
  const failureOf = (result: unknown) =>
    (result as CraftHttpClientError).payload.error as {
      status: number;
      error: Error;
    };

  /** Runs what a service would yield, then sends the request. */
  async function send<Request>(
    call: () => Generator<unknown, () => Request, unknown>,
    providers: Provider[] = [],
  ): Promise<Awaited<Request>> {
    CraftTestBed.configureTestingModule({ providers });
    const { NamedClientCaller } = craftService(
      { name: 'NamedClientCaller', providedIn: 'global' },
      function* () {
        yield* craftExpose('load', yield* call());
      },
    );
    return await CraftTestBed.runInCraftContext(() =>
      (
        craftUse(NamedClientCaller()) as unknown as { load: () => Request }
      ).load(),
    );
  }

  it('sends the headers of the client to its base URL', async () => {
    const { ShopHttp } = craftHttpClient(
      { name: 'ShopHttp', baseUrl: `${API}/v1` },
      function* () {
        return { 'X-Locale': 'fr', 'X-Absent': undefined, 'X-Null': null };
      },
    );
    const result = await send(() =>
      ShopHttp.get(() => ({
        url: '/cart',
        params: { page: 2 },
        success: response<{ ok: boolean }>(),
      })),
    );
    expect(result).toEqual({ ok: true });
    expect(sentUrl()).toBe(`${API}/v1/cart?page=2`);
    expect(sent()).toEqual({ 'x-locale': 'fr' });
    expect(sentInit().redirect).toBe('error');
  });

  it('has every method of CraftHttpClient, and a raw put', async () => {
    const { MethodsHttp } = craftHttpClient(
      { name: 'MethodsHttp', baseUrl: API },
      function* () {
        return { 'X-Locale': 'fr' };
      },
    );
    const json = () => ({
      url: '/a' as const,
      payload: { a: 1 },
      success: response<unknown>(),
    });
    const calls = [
      () => MethodsHttp.get(() => ({ url: '/a', success: response() })),
      () => MethodsHttp.delete(() => ({ url: '/a', success: response() })),
      () => MethodsHttp.post(json),
      () => MethodsHttp.put(json),
      () => MethodsHttp.patch(json),
      () => MethodsHttp.request(() => ({ ...json(), method: 'QUERY' })),
      () =>
        MethodsHttp.putBinary(() => ({
          url: '/a',
          payload: 'raw',
          success: response(),
        })),
    ];
    for (const call of calls) {
      CraftTestBed.resetTestingModule();
      await send(call as never);
    }
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init.method, init.body]),
    ).toEqual([
      [`${API}/a`, 'GET', undefined],
      [`${API}/a`, 'DELETE', undefined],
      [`${API}/a`, 'POST', '{"a":1}'],
      [`${API}/a`, 'PUT', '{"a":1}'],
      [`${API}/a`, 'PATCH', '{"a":1}'],
      [`${API}/a`, 'QUERY', '{"a":1}'],
      [`${API}/a`, 'PUT', 'raw'],
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect((init.headers as Headers).get('x-locale')).toBe('fr');
    }
  });

  it('adds nothing to CraftHttpClient nor to another client', async () => {
    craftHttpClient({ name: 'WithToken', baseUrl: API }, function* () {
      return { Authorization: 'Bearer secret' };
    });
    const { PublicHttp } = craftHttpClient({
      name: 'PublicHttp',
      baseUrl: API,
    });
    await send(() =>
      PublicHttp.get(() => ({ url: '/a', success: response<unknown>() })),
    );
    CraftTestBed.resetTestingModule();
    await send(() =>
      CraftHttpClient.get(() => ({
        url: `${API}/a`,
        success: response<unknown>(),
      })),
    );
    expect([sent(0), sent(1)]).toEqual([{}, {}]);
    expect(sentInit(0)).not.toHaveProperty('redirect');
  });

  it.each([
    ['another host', 'https://evil.example/cart'],
    ['a protocol-relative URL', '//evil.example/cart'],
    ['a protocol-relative URL with a backslash', '/\\evil.example/cart'],
    ['a protocol-relative URL behind a space', ' //evil.example/cart'],
    ['a subdomain', 'https://v2.api.example.com/cart'],
    ['another scheme', 'http://api.example.com/cart'],
    ['another port', 'https://api.example.com:8443/cart'],
    ['the origin as credentials', 'https://api.example.com@evil.example/cart'],
    ['a suffix of the host', '.evil.example/cart'],
    ['credentials written after the base', '@evil.example/cart'],
    ['a path without a slash', 'cart'],
    ['a data URL', 'data:text/plain,a'],
    ['an empty URL', ''],
  ])('sends nothing to %s', async (_case, url) => {
    // A page of the API itself: a relative URL must not slip through it.
    vi.stubGlobal('location', { href: `${API}/page` });
    const headers = vi.fn(function* () {
      return { Authorization: 'Bearer secret' };
    });
    const { GuardedHttp } = craftHttpClient(
      { name: 'GuardedHttp', baseUrl: API },
      headers,
    );
    const result = await send(() =>
      GuardedHttp.get(() => ({ url, success: response<unknown>() })),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(headers).not.toHaveBeenCalled();
    expect(result).toMatchObject({ _tag: 'HttpError' });
    const { status, error } = failureOf(result);
    expect(status).toBe(0);
    expect(error.message).toContain('GuardedHttp');
  });

  it('follows a complete URL of its own origin', async () => {
    const { PagedHttp } = craftHttpClient(
      { name: 'PagedHttp', baseUrl: `${API}/v1` },
      function* () {
        return { 'X-Locale': 'fr' };
      },
    );
    const next: string = `${API}/v1/cart?page=2`;
    await send(() =>
      PagedHttp.get(() => ({ url: next, success: response<unknown>() })),
    );
    expect(sentUrl()).toBe(next);
    expect(sent()).toEqual({ 'x-locale': 'fr' });
  });

  it('accepts a base path on the origin of the page', async () => {
    vi.stubGlobal('location', { href: 'https://shop.example/fr/cart' });
    const { PageHttp } = craftHttpClient(
      { name: 'PageHttp', baseUrl: '/api' },
      function* () {
        return { 'X-Locale': 'fr' };
      },
    );
    await send(() =>
      PageHttp.get(() => ({ url: '/cart', success: response<unknown>() })),
    );
    expect(sentUrl()).toBe('/api/cart');
    expect(sent()).toEqual({ 'x-locale': 'fr' });
  });

  it.each([
    '',
    '/',
    '//api.example.com',
    'api.example.com',
    'ftp://api.example.com',
    'https://api.example.com/',
    'https://api.example.com?a=1',
    'https://api.example.com#a',
    'https://user:pass@api.example.com',
    'https:api.example.com',
  ])('refuses the base URL "%s"', (baseUrl) => {
    expect(() => craftHttpClient({ name: 'BadHttp', baseUrl })).toThrow(
      'craftHttpClient("BadHttp"): baseUrl must be',
    );
  });

  it('keeps the header written on the request', async () => {
    const { MergedHttp } = craftHttpClient(
      { name: 'MergedHttp', baseUrl: API },
      function* () {
        return { 'X-Locale': 'fr', 'X-A': 'a' };
      },
    );
    await send(() =>
      MergedHttp.get(() => ({
        url: '/a',
        headers: { 'x-locale': 'en' },
        success: response<unknown>(),
      })),
    );
    expect(sent()).toEqual({ 'x-a': 'a', 'x-locale': 'en' });
  });

  it('lets the session it reads send its own requests with another client', async () => {
    const { LoginHttp } = craftHttpClient({ name: 'LoginHttp', baseUrl: API });
    const { ClientSession } = craftService(
      { name: 'ClientSession', providedIn: 'global' },
      function* () {
        const login = yield* LoginHttp.post(() => ({
          url: '/users/anonymous',
          payload: {},
          success: response<unknown>(),
        }));
        yield* craftExpose('login', login);
        yield* state('token', null as string | null, function* ({ set }) {
          yield* craftMethod('renew', (token: string) => set(token));
        });
      },
    );
    const { SessionHttp } = craftHttpClient(
      { name: 'SessionHttp', baseUrl: API },
      function* () {
        const token = yield* ClientSession.token();
        return { Authorization: token ? `Bearer ${token}` : undefined };
      },
    );
    const { SessionCaller } = craftService(
      { name: 'SessionCaller', providedIn: 'global' },
      function* () {
        const load = yield* SessionHttp.get(() => ({
          url: '/cart',
          success: response<unknown>(),
        }));
        yield* craftExpose('load', load);
      },
    );
    CraftTestBed.configureTestingModule({});
    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(SessionCaller());
      const session = craftUse(ClientSession());
      await api.load();
      session.token.renew('one');
      const first = api.load();
      session.token.renew('two');
      await Promise.all([first, api.load(), session.login()]);
    });
    expect([sent(0), sent(1), sent(2)]).toEqual([
      {},
      { authorization: 'Bearer one' },
      { authorization: 'Bearer two' },
    ]);
    expect(sentUrl(3)).toBe(`${API}/users/anonymous`);
    expect((sentInit(3).headers as Headers).has('authorization')).toBe(false);
  });

  it('hides the headers from the function wrappers and does not track them', async () => {
    const token = signal('one');
    const returned: unknown[] = [];
    const compute = vi.fn(function* () {
      return { 'X-Token': token() };
    });
    const { UntrackedHttp } = craftHttpClient(
      { name: 'UntrackedHttp', baseUrl: API },
      compute,
    );
    CraftTestBed.configureTestingModule({
      providers: [
        provideFnWrapper('test', function* (factory, thisArg, args) {
          const result = yield* factory.apply(thisArg, args);
          returned.push(result);
          return result;
        }),
      ],
    });
    const { UntrackedCaller } = craftService(
      { name: 'UntrackedCaller', providedIn: 'global' },
      function* () {
        const load = yield* UntrackedHttp.get(() => ({
          url: '/a',
          success: response<unknown>(),
        }));
        yield* craftEffect('send', () => {
          void load();
        });
      },
    );
    CraftTestBed.runInCraftContext(() => craftUse(UntrackedCaller()));
    CraftTestBed.flushEffects();
    token.set('two');
    CraftTestBed.flushEffects();
    expect(compute).toHaveBeenCalledOnce();
    expect(returned).not.toContainEqual({ 'X-Token': 'one' });
  });

  it('does not send the request when the headers fail', async () => {
    const cause = new Error('no session');
    const { FailingHttp } = craftHttpClient(
      { name: 'FailingHttp', baseUrl: API },
      // oxlint-disable-next-line require-yield
      function* (): Generator<never, Record<string, string>, unknown> {
        throw cause;
      },
    );
    const result = await send(() =>
      FailingHttp.get(() => ({ url: '/a', success: response<unknown>() })),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    const { status, error } = failureOf(result);
    expect(status).toBe(0);
    expect(error).toBeInstanceOf(CraftHttpHeadersError);
    expect(error.cause).toBe(cause);
  });

  it('names an invalid header without quoting its value', async () => {
    const { InvalidHttp } = craftHttpClient(
      { name: 'InvalidHttp', baseUrl: API },
      function* () {
        return { 'X-Token': 'secret\nvalue' };
      },
    );
    const result = await send(() =>
      InvalidHttp.get(() => ({ url: '/a', success: response<unknown>() })),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    const { message } = failureOf(result).error;
    expect(message).toContain('"X-Token"');
    expect(message).not.toContain('secret');
  });

  it('traces the whole URL without the headers, and does not compute them for a replayed response', async () => {
    const seen: CraftHttpTraceContext[] = [];
    const headers = vi.fn(function* () {
      return { 'X-Token': 'secret' };
    });
    const { TracedHttp } = craftHttpClient(
      { name: 'TracedHttp', baseUrl: API },
      headers,
    );
    await send(
      () =>
        TracedHttp.get(() => ({
          url: '/cart',
          replayKey: 'cart',
          success: response<unknown>(),
        })),
      [
        provideCraftHttpTrace(async (context: CraftHttpTraceContext) => {
          seen.push(context);
          return { ok: true };
        }),
      ],
    );
    expect(seen).toMatchObject([
      { method: 'GET', url: `${API}/cart`, replayKey: 'cart' },
    ]);
    expect(JSON.stringify(seen)).not.toMatch(/secret|x-token/i);
    expect(headers).not.toHaveBeenCalled();
  });
});

describe('craftHttpClient with a real redirect', () => {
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
    const { RedirectedHttp } = craftHttpClient(
      { name: 'RedirectedHttp', baseUrl: originOf(api) },
      function* () {
        return { 'X-Token': 'secret' };
      },
    );
    const { RedirectedApi } = craftService(
      { name: 'RedirectedApi', providedIn: 'global' },
      function* () {
        const load = yield* RedirectedHttp.get(() => ({
          url: '/a',
          success: response<unknown>(),
        }));
        yield* craftExpose('load', load);
      },
    );
    CraftTestBed.configureTestingModule({});
    const result = await CraftTestBed.runInCraftContext(() =>
      craftUse(RedirectedApi()).load(),
    );
    expect(result).toMatchObject({ _tag: 'HttpError' });
    expect(received).toEqual([]);
  });
});
