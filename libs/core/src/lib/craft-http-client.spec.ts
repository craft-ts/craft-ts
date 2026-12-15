import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { vi } from 'vitest';
import {
  provideCraftHttpTrace,
  type CraftHttpTraceContext,
} from './craft-http-trace';
import {
  CraftBinaryHttpClient,
  CraftHttpClient,
  response,
  type CraftHttpClientBodyExceptionDependency,
  type CraftHttpClientError,
  type ExtractCraftHttpClientExceptionBodyType,
  type ExtractCraftHttpClientExceptionDependencies,
  type CraftHttpRequest,
  type HttpResponseDecodeError,
  getCraftHttpRequestExceptionDependencies,
  parseLinkHeader,
} from './craft-http-client';
import { craftException, isCraftException } from './craft-exception';
import {
  craftService,
  type GetServiceDependencies,
  type GetServiceOutput,
} from './craft-service';
import { mock, setupCraftServiceTest } from './setup-craft-service-test';
import { craftExpose } from './craft-primitive-gen';

type PendingFetchRequest = {
  input: string;
  init: RequestInit;
  resolve: (response: Response) => void;
  settled: boolean;
};

class FetchTestingController {
  readonly pending: PendingFetchRequest[] = [];
  readonly fetch = vi.fn(
    (input: string | URL | Request, init: RequestInit = {}) =>
      new Promise<Response>((resolve) => {
        this.pending.push({
          input: String(input),
          init,
          resolve,
          settled: false,
        });
      }),
  );

  expectOne(
    matcher:
      | string
      | ((request: { url: string; params: URLSearchParams }) => boolean),
  ) {
    const pending = this.pending.find((request) => {
      if (request.settled) {
        return false;
      }

      const [urlWithQuery] = request.input.split('#');
      const [url, query = ''] = urlWithQuery.split('?');
      return typeof matcher === 'string'
        ? url === matcher
        : matcher({ url, params: new URLSearchParams(query) });
    });

    if (!pending) {
      throw new Error('Expected one matching fetch request');
    }

    return {
      request: {
        method: pending.init.method ?? 'GET',
        body:
          typeof pending.init.body === 'string'
            ? JSON.parse(pending.init.body)
            : pending.init.body,
      },
      flush: (
        body: unknown,
        init: {
          status?: number;
          statusText?: string;
          headers?: HeadersInit;
        } = {},
      ) => {
        pending.settled = true;
        pending.resolve(
          new Response(JSON.stringify(body), {
            status: init.status ?? 200,
            statusText: init.statusText,
            headers: init.headers,
          }),
        );
      },
    };
  }

  verify() {
    expect(this.pending.filter((request) => !request.settled)).toEqual([]);
  }
}

let fetchTesting: FetchTestingController;

describe('CraftHttpClient', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({});
    vi.restoreAllMocks();
    fetchTesting = new FetchTestingController();
    vi.stubGlobal('fetch', fetchTesting.fetch);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('passes a stable replayKey through the traced HTTP request context', async () => {
    const contexts: CraftHttpTraceContext[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftHttpTrace(async (context, next) => {
          contexts.push(context);
          return next();
        }),
      ],
    });
    const { ReplayKeyApi } = craftService(
      { name: 'ReplayKeyApi', providedIn: 'global' },
      function* () {
        const load = yield* CraftHttpClient.get(() => ({
          url: '/api/replay-key',
          replayKey: 'profile-a',
          success: response<{ ok: boolean }>(),
        }));
        yield* craftExpose('load', load);
      },
    );
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );

    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(ReplayKeyApi());
      await api.load();
    });

    expect(contexts).toMatchObject([
      { method: 'GET', url: '/api/replay-key', replayKey: 'profile-a' },
    ]);
  });

  it('should reject the previous explicit generic overload', () => {
    if (false) {
      type User = { id: string };

      craftService(
        { name: 'InvalidHttpApi', providedIn: 'global' },
        function* () {
          // @ts-expect-error CraftHttpClient now requires a declarative builder callback
          const invalidGet = yield* CraftHttpClient.get<User[]>();

          yield* craftExpose('invalidGet', invalidGet);
        },
      );
    }
  });

  it('should return a promise of the success type for GET requests with fixed params', async () => {
    type User = { id: string; email: string };

    const { UsersApi } = craftService(
      { name: 'UsersApi', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          params: {
            page: 1,
            search: 'john',
          },
          success: response<User[]>(),
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    type UsersApi = GetServiceOutput<typeof UsersApi>;
    type GetUsersResult = Awaited<ReturnType<UsersApi['getUsers']>>;

    expectTypeOf<GetUsersResult>().toEqualTypeOf<
      User[] | CraftHttpClientError
    >();

    await CraftTestBed.runInCraftContext(async () => {
      const usersApi = craftUse(UsersApi());
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: '1',
              email: 'john@doe.com',
            },
          ] satisfies User[]),
          { status: 200 },
        ),
      );

      const resultPromise = usersApi.getUsers();

      expect(fetch).toHaveBeenCalledWith(
        '/api/users?page=1&search=john',
        expect.objectContaining({ method: 'GET' }),
      );

      await expect(resultPromise).resolves.toEqual([
        {
          id: '1',
          email: 'john@doe.com',
        },
      ]);
    });
  });

  it('should decode successful HTTP responses at runtime and infer the decoded type', async () => {
    type User = { id: string; email: string };
    const decoder = {
      decode: (input: unknown): User => {
        if (
          !input ||
          typeof input !== 'object' ||
          typeof (input as { id?: unknown }).id !== 'string' ||
          typeof (input as { email?: unknown }).email !== 'string'
        ) {
          throw new Error('Invalid user');
        }

        return input as User;
      },
    };

    const { UsersDecodedApi } = craftService(
      { name: 'UsersDecodedApi', providedIn: 'global' },
      function* () {
        const getUser = yield* CraftHttpClient.get(() => ({
          url: '/api/user',
          success: response(decoder),
        }));

        yield* craftExpose('getUser', getUser);
      },
    );

    type UsersApi = GetServiceOutput<typeof UsersDecodedApi>;
    type GetUserResult = Awaited<ReturnType<UsersApi['getUser']>>;
    expectTypeOf<GetUserResult>().toEqualTypeOf<
      User | HttpResponseDecodeError | CraftHttpClientError
    >();

    const httpTesting = fetchTesting;
    await CraftTestBed.runInCraftContext(async () => {
      const usersApi = craftUse(UsersDecodedApi());
      const resultPromise = usersApi.getUser();
      const request = httpTesting.expectOne('/api/user');
      request.flush({ id: '1', email: 'john@doe.com' });
      await expect(resultPromise).resolves.toEqual({
        id: '1',
        email: 'john@doe.com',
      });
    });
    httpTesting.verify();
  });

  it('should turn an invalid decoded response into HttpResponseDecodeError', async () => {
    const nativeError = new Error('Invalid user');
    const decoder = {
      decode: () => {
        throw nativeError;
      },
    };

    const { InvalidDecodedApi } = craftService(
      { name: 'InvalidDecodedApi', providedIn: 'global' },
      function* () {
        const getUser = yield* CraftHttpClient.get(() => ({
          url: '/api/user',
          success: response(decoder),
        }));

        yield* craftExpose('getUser', getUser);
      },
    );

    const httpTesting = fetchTesting;
    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(InvalidDecodedApi());
      const resultPromise = api.getUser();
      const request = httpTesting.expectOne('/api/user');
      const rawResponse = { id: 1 };
      request.flush(rawResponse);

      const result = await resultPromise;
      expect(isCraftException(result)).toBe(true);
      if (!isCraftException(result)) {
        throw new Error('Expected a decode exception');
      }
      expect(result._tag).toBe('HttpResponseDecodeError');
      expect(result.payload).toEqual({
        method: 'GET',
        url: '/api/user',
        response: rawResponse,
        error: nativeError,
      });
    });
    httpTesting.verify();
  });

  it('should support asynchronous HTTP decoders', async () => {
    const { AsyncDecodedApi } = craftService(
      { name: 'AsyncDecodedApi', providedIn: 'global' },
      function* () {
        const getValue = yield* CraftHttpClient.get(() => ({
          url: '/api/value',
          success: response({
            decode: async (input: unknown) => ({
              value: (input as { value: number }).value,
            }),
          }),
        }));

        yield* craftExpose('getValue', getValue);
      },
    );

    const httpTesting = fetchTesting;
    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(AsyncDecodedApi());
      const resultPromise = api.getValue();
      const request = httpTesting.expectOne('/api/value');
      request.flush({ value: 3 });
      await expect(resultPromise).resolves.toEqual({ value: 3 });
    });
    httpTesting.verify();
  });

  describe('decoder context', () => {
    const { LinkedApi } = craftService(
      { name: 'LinkedApi', providedIn: 'global' },
      function* () {
        const getPage = yield* CraftHttpClient.get(() => ({
          url: '/api/items',
          success: response({
            decode: (body: unknown, { headers, status }) => ({
              items: body as number[],
              nextUrl: parseLinkHeader(headers.get('Link')).next,
              status,
            }),
          }),
        }));

        yield* craftExpose('getPage', getPage);
      },
    );

    const readPage = async (init: {
      headers?: HeadersInit;
      status?: number;
    }) => {
      let result: unknown;
      await CraftTestBed.runInCraftContext(async () => {
        const resultPromise = craftUse(LinkedApi()).getPage();
        fetchTesting.expectOne('/api/items').flush([1, 2], init);
        result = await resultPromise;
      });
      return result;
    };

    it('gives the decoder the headers and the status of the response', async () => {
      await expect(
        readPage({
          status: 200,
          headers: { Link: '<https://api.test/items?page=2>; rel="next"' },
        }),
      ).resolves.toEqual({
        items: [1, 2],
        nextUrl: 'https://api.test/items?page=2',
        status: 200,
      });
    });

    it('decodes a response whose header is absent', async () => {
      await expect(readPage({ status: 203 })).resolves.toEqual({
        items: [1, 2],
        nextUrl: undefined,
        status: 203,
      });
    });

    it('decodes a response whose Link header is malformed', async () => {
      await expect(
        readPage({ headers: { Link: '<<;;rel= next, garbage"' } }),
      ).resolves.toEqual({ items: [1, 2], nextUrl: undefined, status: 200 });
    });
  });

  describe('parseLinkHeader', () => {
    it('reads every rel of a GitHub-style header', () => {
      expect(
        parseLinkHeader(
          '<https://api.test/r?page=2>; rel="next", <https://api.test/r?page=9>; rel="last"',
        ),
      ).toEqual({
        next: 'https://api.test/r?page=2',
        last: 'https://api.test/r?page=9',
      });
    });

    it('accepts unquoted and multi-valued rels, other params and case', () => {
      expect(
        parseLinkHeader('</a>; title="x"; REL=next, </b>; rel="prev first"'),
      ).toEqual({ next: '/a', prev: '/b', first: '/b' });
    });

    it('keeps the first entry of a repeated rel', () => {
      expect(parseLinkHeader('</a>; rel="next", </b>; rel="next"')).toEqual({
        next: '/a',
      });
    });

    it('never throws on absent or malformed input', () => {
      for (const input of [
        null,
        undefined,
        '',
        'rel="next"',
        '<>; rel="next"',
        '</a>',
        '</a>; rel=',
        '</a; rel="next"',
        '</a>; rel="__proto__"',
      ]) {
        expect(parseLinkHeader(input)).toEqual({});
      }
    });
  });

  it('should normalize a flat params object before sending the request', async () => {
    type User = { id: string; email: string };

    const { UsersFilterApi } = craftService(
      { name: 'UsersFilterApi', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          params: {
            search: 'john',
            page: 2,
            active: true,
            status: undefined,
          },
          success: response<User[]>(),
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const usersApi = craftUse(UsersFilterApi());
      const resultPromise = usersApi.getUsers();

      const request = httpTesting.expectOne((pendingRequest) => {
        const params = pendingRequest.params;
        return (
          pendingRequest.url === '/api/users' &&
          params.get('search') === 'john' &&
          params.get('page') === '2' &&
          params.get('active') === 'true' &&
          params.has('status') === false
        );
      });
      expect(request.request.method).toBe('GET');
      request.flush([]);

      await expect(resultPromise).resolves.toEqual([]);
    });

    httpTesting.verify();
  });

  it('should preserve repeated URLSearchParams when calling fetch', async () => {
    type User = { id: string; email: string };
    const params = new URLSearchParams();
    params.append('tag', 'a');
    params.append('tag', 'b');

    const { UsersUrlSearchParamsApi } = craftService(
      { name: 'UsersUrlSearchParamsApi', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          params,
          success: response<User[]>(),
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const usersApi = craftUse(UsersUrlSearchParamsApi());
      const resultPromise = usersApi.getUsers();

      const request = httpTesting.expectOne(
        (pendingRequest) =>
          pendingRequest.url === '/api/users' &&
          pendingRequest.params.getAll('tag').join(',') === 'a,b',
      );
      request.flush([]);

      await expect(resultPromise).resolves.toEqual([]);
    });

    httpTesting.verify();
  });

  it('should keep request.params as the original object (normalization stays at call time)', () => {
    type User = { id: string; email: string };
    const fixedParams = {
      search: 'john',
      active: true,
      status: undefined,
    } as const;

    const { UsersParamsIdentityApi } = craftService(
      { name: 'UsersParamsIdentityApi', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          params: fixedParams,
          success: response<User[]>(),
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    CraftTestBed.runInCraftContext(() => {
      const usersApi = craftUse(UsersParamsIdentityApi());

      expect(usersApi.getUsers.params).toEqual({
        search: 'john',
        active: true,
        status: undefined,
      });
      expect(usersApi.getUsers.params).toBe(fixedParams);
    });
  });

  it('should map HttpClient failures to a custom craftException when declared', async () => {
    type User = { id: string; email: string };
    const usersNotFound = () =>
      craftException(
        {
          _tag: 'USERS_NOT_FOUND',
          scope: 'UsersApi',
        },
        {
          reason: 'missing',
        },
      );
    type UsersNotFound = ReturnType<typeof usersNotFound>;

    const { UsersApiOnCustomError } = craftService(
      { name: 'UsersApiOnCustomError', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          success: response<User[]>(),
          exceptions: [
            function* ({ status }) {
              if (!(yield* status(404))) {
                return;
              }

              return usersNotFound();
            },
          ],
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    type UsersApi = GetServiceOutput<typeof UsersApiOnCustomError>;
    type GetUsersResult = Awaited<ReturnType<UsersApi['getUsers']>>;
    type UsersNotFoundFromHttpResult = Extract<
      GetUsersResult,
      { _tag: 'USERS_NOT_FOUND' }
    >;

    expectTypeOf<
      Exclude<GetUsersResult, UsersNotFoundFromHttpResult>
    >().toEqualTypeOf<User[] | CraftHttpClientError>();
    expectTypeOf<UsersNotFoundFromHttpResult>().toMatchTypeOf<UsersNotFound>();
    expectTypeOf<
      ExtractCraftHttpClientExceptionDependencies<UsersNotFoundFromHttpResult>
    >().toEqualTypeOf<{
      source: 'status';
      mode: 'match';
      expected: 404;
    }>();

    const httpTesting = fetchTesting;

    const observedExceptions: unknown[] = [];
    const captureGlobal = globalThis as unknown as {
      __craftVisualException?: (detail: unknown) => void;
    };
    captureGlobal.__craftVisualException = (detail) => {
      observedExceptions.push(detail);
    };
    try {
      await CraftTestBed.runInCraftContext(async () => {
        const usersApi = craftUse(UsersApiOnCustomError());
        const resultPromise = usersApi.getUsers();

        const request = httpTesting.expectOne('/api/users');
        expect(request.request.method).toBe('GET');
        request.flush(
          {
            message: 'missing',
          },
          {
            status: 404,
            statusText: 'Not Found',
          },
        );

        await expect(resultPromise).resolves.toEqual(usersNotFound());
      });

      expect(observedExceptions).toEqual([
        { endpoint: 'GET /api/users', discriminant: 'USERS_NOT_FOUND' },
      ]);
    } finally {
      delete captureGlobal.__craftVisualException;
    }
    httpTesting.verify();
  });

  it('should convert unmapped HttpClient failures to CraftHttpClientError', async () => {
    type User = { id: string; email: string };

    const { UsersApiOnError } = craftService(
      { name: 'UsersApiOnError', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          success: response<User[]>(),
          exceptions: [
            function* ({ status }) {
              yield* status(404);
              return;
            },
          ],
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const usersApi = craftUse(UsersApiOnError());
      const resultPromise = usersApi.getUsers();

      const request = httpTesting.expectOne('/api/users');
      expect(request.request.method).toBe('GET');
      request.flush(
        {
          message: 'boom',
        },
        {
          status: 500,
          statusText: 'Server Error',
        },
      );

      const result = await resultPromise;

      expect(isCraftException(result)).toBe(true);

      if (!isCraftException(result)) {
        throw new Error('Expected CraftHttpClient to return a craftException');
      }

      const httpError = result as CraftHttpClientError;

      expect(httpError._tag).toBe('HttpError');
      expect(httpError.scope).toBe('HttpClient');
      expect(httpError.identifier).toBe('GET /api/users');
      expect(httpError.payload.method).toBe('GET');
      expect(httpError.payload.url).toBe('/api/users');
      expect(httpError.payload.error).toEqual(
        expect.objectContaining({
          status: 500,
          statusText: 'Server Error',
        }),
      );
      expect(httpError.payload.error.status).toBe(500);
      expect(httpError.payload.error.statusText).toBe('Server Error');
    });

    httpTesting.verify();
  });

  it('should treat non-2xx responses as HTTP errors', async () => {
    const { ThreeOhFourApi } = craftService(
      { name: 'ThreeOhFourApi', providedIn: 'global' },
      function* () {
        const load = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/cache',
          success: response<null>(),
        }));
        yield* craftExpose('load', load);
      },
    );

    await CraftTestBed.runInCraftContext(async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(null, { status: 304, statusText: 'Not Modified' }),
      );
      const result = await craftUse(ThreeOhFourApi()).load();

      expect(isCraftException(result)).toBe(true);
      expect((result as CraftHttpClientError).payload.error.status).toBe(304);
    });
  });

  it('should support composed status, code and content matchers', async () => {
    type LoginResult = { token: string };
    const passwordRequired = () =>
      craftException(
        {
          _tag: 'PASSWORD_REQUIRED',
          scope: 'AuthApi',
        },
        {
          field: 'password',
        },
      );
    type PasswordRequired = ReturnType<typeof passwordRequired>;

    const { AuthApi } = craftService(
      { name: 'AuthApi', providedIn: 'global' },
      function* () {
        const login = yield* CraftHttpClient.post(({ response }) => ({
          url: '/api/login',
          payload: {
            email: 'john@doe.com',
          },
          success: response<LoginResult>(),
          exceptions: [
            function* ({ status, code, content }) {
              if (!(yield* status(400))) {
                return;
              }

              if (!(yield* code('PASSWORD_REQUIRED'))) {
                return;
              }

              if (!(yield* content('Password is required'))) {
                return;
              }

              return passwordRequired();
            },
          ],
        }));

        yield* craftExpose('login', login);
      },
    );

    type AuthApi = GetServiceOutput<typeof AuthApi>;
    type LoginResultUnion = Awaited<ReturnType<AuthApi['login']>>;
    type PasswordRequiredFromHttpResult = Extract<
      LoginResultUnion,
      { _tag: 'PASSWORD_REQUIRED' }
    >;

    expectTypeOf<
      Exclude<LoginResultUnion, PasswordRequiredFromHttpResult>
    >().toEqualTypeOf<LoginResult | CraftHttpClientError>();
    expectTypeOf<PasswordRequiredFromHttpResult>().toMatchTypeOf<PasswordRequired>();
    expectTypeOf<
      ExtractCraftHttpClientExceptionDependencies<PasswordRequiredFromHttpResult>
    >().toEqualTypeOf<
      | {
          source: 'status';
          mode: 'match';
          expected: 400;
        }
      | {
          source: 'code';
          mode: 'match';
          expected: 'PASSWORD_REQUIRED';
        }
      | {
          source: 'content';
          mode: 'match';
          expected: 'Password is required';
        }
    >();

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const authApi = craftUse(AuthApi());
      const resultPromise = authApi.login();

      const request = httpTesting.expectOne('/api/login');
      expect(request.request.method).toBe('POST');
      request.flush(
        {
          code: 'PASSWORD_REQUIRED',
          message: 'Password is required',
        },
        {
          status: 400,
          statusText: 'Bad Request',
        },
      );

      await expect(resultPromise).resolves.toEqual(passwordRequired());
    });

    httpTesting.verify();
  });

  it('should support body-based exception rules for non standard payloads', async () => {
    type LoginResult = { token: string };
    const invalidPasswordPayload = () =>
      craftException(
        {
          _tag: 'INVALID_PASSWORD_PAYLOAD',
          scope: 'AuthApi',
        },
        {
          field: 'password',
        },
      );

    const { AuthApiOnBodyRule } = craftService(
      { name: 'AuthApiOnBodyRule', providedIn: 'global' },
      function* () {
        const login = yield* CraftHttpClient.post(({ response }) => ({
          url: '/api/login',
          payload: {
            email: 'john@doe.com',
          },
          success: response<LoginResult>(),
          exceptions: [
            function* ({ body }) {
              const payload = yield* body<{
                errors?: Array<{ field: string; message: string }>;
              }>();

              if (
                !payload.errors?.some((error) => error.field === 'password')
              ) {
                return;
              }

              return invalidPasswordPayload();
            },
          ],
        }));

        yield* craftExpose('login', login);
      },
    );

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const authApi = craftUse(AuthApiOnBodyRule());
      const resultPromise = authApi.login();

      const request = httpTesting.expectOne('/api/login');
      request.flush(
        {
          errors: [
            {
              field: 'password',
              message: 'required',
            },
          ],
        },
        {
          status: 422,
          statusText: 'Unprocessable Entity',
        },
      );

      await expect(resultPromise).resolves.toEqual(invalidPasswordPayload());
    });

    httpTesting.verify();
  });

  it('should support header-based exception rules', async () => {
    type LoginResult = { token: string };
    const rateLimited = () =>
      craftException({
        _tag: 'RATE_LIMITED',
        scope: 'AuthApi',
      });

    const { AuthApiOnHeaderRule } = craftService(
      { name: 'AuthApiOnHeaderRule', providedIn: 'global' },
      function* () {
        const login = yield* CraftHttpClient.post(({ response }) => ({
          url: '/api/login',
          payload: {
            email: 'john@doe.com',
          },
          success: response<LoginResult>(),
          exceptions: [
            function* ({ status, header }) {
              if (!(yield* status(429))) {
                return;
              }

              if (!(yield* header('x-error-kind', 'rate-limit'))) {
                return;
              }

              return rateLimited();
            },
          ],
        }));

        yield* craftExpose('login', login);
      },
    );

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const authApi = craftUse(AuthApiOnHeaderRule());
      const resultPromise = authApi.login();

      const request = httpTesting.expectOne('/api/login');
      request.flush(
        {
          message: 'Too many requests',
        },
        {
          status: 429,
          statusText: 'Too Many Requests',
          headers: {
            'x-error-kind': 'rate-limit',
          },
        },
      );

      await expect(resultPromise).resolves.toEqual(rateLimited());
    });

    httpTesting.verify();
  });

  it('should return the first matching exception rule', async () => {
    type LoginResult = { token: string };
    const genericBadRequest = () =>
      craftException({
        _tag: 'GENERIC_BAD_REQUEST',
        scope: 'AuthApi',
      });
    const passwordRequired = () =>
      craftException({
        _tag: 'PASSWORD_REQUIRED',
        scope: 'AuthApi',
      });

    const { AuthApiOnRulePriority } = craftService(
      { name: 'AuthApiOnRulePriority', providedIn: 'global' },
      function* () {
        const login = yield* CraftHttpClient.post(({ response }) => ({
          url: '/api/login',
          payload: {
            email: 'john@doe.com',
          },
          success: response<LoginResult>(),
          exceptions: [
            function* ({ status }) {
              if (!(yield* status(400))) {
                return;
              }

              return genericBadRequest();
            },
            function* ({ status, code }) {
              if (!(yield* status(400))) {
                return;
              }

              if (!(yield* code('PASSWORD_REQUIRED'))) {
                return;
              }

              return passwordRequired();
            },
          ],
        }));

        yield* craftExpose('login', login);
      },
    );

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const authApi = craftUse(AuthApiOnRulePriority());
      const resultPromise = authApi.login();

      const request = httpTesting.expectOne('/api/login');
      request.flush(
        {
          code: 'PASSWORD_REQUIRED',
          message: 'Password is required',
        },
        {
          status: 400,
          statusText: 'Bad Request',
        },
      );

      await expect(resultPromise).resolves.toEqual(genericBadRequest());
    });

    httpTesting.verify();
  });

  it('should return a promise of the success type for POST requests with a fixed payload', async () => {
    type User = { id: string; email: string };

    const { UsersApiPost } = craftService(
      { name: 'UsersApiPost', providedIn: 'global' },
      function* () {
        const createUser = yield* CraftHttpClient.post(({ response }) => ({
          url: '/api/users',
          payload: {
            email: 'john@doe.com',
          },
          success: response<User>(),
        }));

        yield* craftExpose('createUser', createUser);
      },
    );

    const httpTesting = fetchTesting;

    await CraftTestBed.runInCraftContext(async () => {
      const usersApi = craftUse(UsersApiPost());
      const resultPromise = usersApi.createUser();

      const request = httpTesting.expectOne('/api/users');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({
        email: 'john@doe.com',
      });
      request.flush({
        id: '1',
        email: 'john@doe.com',
      } satisfies User);

      await expect(resultPromise).resolves.toEqual({
        id: '1',
        email: 'john@doe.com',
      });
    });

    httpTesting.verify();
  });

  it('should expose the full request contract through the CraftHttpClient dependency typing', () => {
    if (false) {
      type User = { id: string; email: string };
      const fixedParams = { page: 1 } as const;
      const usersNotFound = () =>
        craftException(
          {
            _tag: 'USERS_NOT_FOUND',
            scope: 'UsersApi',
          },
          {
            reason: 'missing',
          },
        );
      type UsersNotFound = ReturnType<typeof usersNotFound>;

      const { UsersFeature } = craftService(
        { name: 'UsersFeature', providedIn: 'global' },
        function* () {
          const getUsers = yield* CraftHttpClient.get(({ response }) => ({
            url: '/api/users',
            params: fixedParams,
            success: response<User[]>(),
            exceptions: [
              function* ({ status }) {
                if (!(yield* status(404))) {
                  return;
                }

                return usersNotFound();
              },
            ],
          }));

          yield* craftExpose('getUsers', getUsers);
        },
      );

      type UsersFeatureDependencies = GetServiceDependencies<
        typeof UsersFeature
      >;
      type HttpDependency =
        UsersFeatureDependencies['dependencies']['CraftHttpClient'];
      type TrackedRequest = HttpDependency['derivedPropertiesUsed']['$self'];
      type TrackedRequestResult = Awaited<ReturnType<TrackedRequest>>;
      type TrackedUsersNotFound = Extract<
        TrackedRequestResult,
        { _tag: 'USERS_NOT_FOUND' }
      >;

      expectTypeOf<HttpDependency['providedIn']>().toEqualTypeOf<'global'>();
      expectTypeOf<HttpDependency['browserBoundary']>().toEqualTypeOf<true>();
      expectTypeOf<HttpDependency['dependencies']>().toEqualTypeOf<{}>();
      expectTypeOf<TrackedRequest['method']>().toEqualTypeOf<'GET'>();
      expectTypeOf<TrackedRequest['url']>().toEqualTypeOf<'/api/users'>();
      expectTypeOf<TrackedRequest['params']>().toEqualTypeOf<
        typeof fixedParams
      >();
      expectTypeOf<TrackedRequest['payload']>().toEqualTypeOf<undefined>();
      expectTypeOf<
        Exclude<TrackedRequestResult, TrackedUsersNotFound>
      >().toEqualTypeOf<User[] | CraftHttpClientError>();
      expectTypeOf<TrackedUsersNotFound>().toMatchTypeOf<UsersNotFound>();
      expectTypeOf<
        ExtractCraftHttpClientExceptionDependencies<TrackedUsersNotFound>
      >().toEqualTypeOf<{
        source: 'status';
        mode: 'match';
        expected: 404;
      }>();
      expectTypeOf<
        HttpDependency['derivedPropertiesExposed']['$self']
      >().toEqualTypeOf<TrackedRequest>();
    }
  });

  it('should allow mocking CraftHttpClient through a minimal $self override', async () => {
    type User = { id: string; email: string };

    const { UsersFeatureForMocks: UsersFeature } = craftService(
      { name: 'UsersFeatureForMocks', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          success: response<User[]>(),
        }));

        yield* craftExpose('load', () => getUsers());
      },
    );

    const requestMock = vi.fn<() => Promise<User[] | CraftHttpClientError>>(
      () =>
        Promise.resolve([
          {
            id: '1',
            email: 'john@doe.com',
          },
        ] satisfies User[]),
    );

    const { sut, mocks } = setupCraftServiceTest(UsersFeature, {
      CraftHttpClient: mock({
        $self: requestMock,
      }),
    });

    await expect(sut.load()).resolves.toEqual([
      {
        id: '1',
        email: 'john@doe.com',
      },
    ]);
    expect(requestMock).toHaveBeenCalledTimes(1);
    expectTypeOf<
      Awaited<ReturnType<typeof mocks.CraftHttpClient>>
    >().toEqualTypeOf<User[] | CraftHttpClientError>();
  });

  it('should expose exception dependencies metadata for each rule', () => {
    type User = { id: string; email: string };

    const { UsersFeatureForDependencies } = craftService(
      { name: 'UsersFeatureForDependencies', providedIn: 'global' },
      function* () {
        const getUsers = yield* CraftHttpClient.get(({ response }) => ({
          url: '/api/users',
          success: response<User[]>(),
          exceptions: [
            function* ({ status, code, content }) {
              if (!(yield* status(400))) {
                return;
              }

              if (!(yield* code('PASSWORD_REQUIRED'))) {
                return;
              }

              if (!(yield* content('Password is required'))) {
                return;
              }

              return craftException({
                _tag: 'PASSWORD_REQUIRED',
                scope: 'UsersFeatureForDependencies',
              });
            },
            function* ({ body, header }) {
              const payload = yield* body<{
                errors?: Array<{ field: 'password' }>;
              }>();

              if (
                !payload.errors?.some((error) => error.field === 'password')
              ) {
                return;
              }

              if (!(yield* header('x-error-kind', 'validation'))) {
                return;
              }

              return craftException({
                _tag: 'VALIDATION_HEADER_ERROR',
                scope: 'UsersFeatureForDependencies',
              });
            },
          ],
        }));

        yield* craftExpose('getUsers', getUsers);
      },
    );

    type UsersFeatureForDependencies = GetServiceOutput<
      typeof UsersFeatureForDependencies
    >;
    type GetUsersDependenciesResult = Awaited<
      ReturnType<UsersFeatureForDependencies['getUsers']>
    >;
    type ValidationHeaderException = Extract<
      GetUsersDependenciesResult,
      { _tag: 'VALIDATION_HEADER_ERROR' }
    >;

    expectTypeOf<
      ExtractCraftHttpClientExceptionBodyType<ValidationHeaderException>
    >().toEqualTypeOf<{
      errors?: Array<{ field: 'password' }>;
    }>();

    expectTypeOf<
      ExtractCraftHttpClientExceptionDependencies<ValidationHeaderException>
    >().toEqualTypeOf<
      | CraftHttpClientBodyExceptionDependency<{
          errors?: Array<{ field: 'password' }>;
        }>
      | {
          source: 'header';
          mode: 'match';
          name: 'x-error-kind';
          expected: 'validation';
        }
    >();

    CraftTestBed.runInCraftContext(() => {
      const usersFeature = craftUse(UsersFeatureForDependencies());

      expect(
        getCraftHttpRequestExceptionDependencies(usersFeature.getUsers),
      ).toEqual([
        {
          ruleIndex: 0,
          dependencies: [
            {
              source: 'status',
              mode: 'match',
              expected: 400,
            },
            {
              source: 'code',
              mode: 'match',
              expected: 'PASSWORD_REQUIRED',
            },
            {
              source: 'content',
              mode: 'match',
              expected: 'Password is required',
            },
          ],
        },
        {
          ruleIndex: 1,
          dependencies: [
            {
              source: 'body',
              mode: 'read',
            },
            {
              source: 'header',
              mode: 'match',
              name: 'x-error-kind',
              expected: 'validation',
            },
          ],
        },
      ]);
    });
  });
});

describe('CraftBinaryHttpClient', () => {
  beforeEach(() => {
    CraftTestBed.resetTestingModule();
    CraftTestBed.configureTestingModule({});
    vi.restoreAllMocks();
    fetchTesting = new FetchTestingController();
    vi.stubGlobal('fetch', fetchTesting.fetch);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('passes a raw Blob body through without JSON serialization', async () => {
    const { UploadApi } = craftService(
      { name: 'UploadApi', providedIn: 'global' },
      function* () {
        const upload = yield* CraftBinaryHttpClient.put(({ response }) => ({
          url: '/api/uploads/1',
          headers: { 'content-type': 'application/octet-stream' },
          payload: new Blob(['binary-content'], {
            type: 'application/octet-stream',
          }),
          success: response<null>(),
        }));

        yield* craftExpose('upload', upload);
      },
    );

    await CraftTestBed.runInCraftContext(async () => {
      const api = craftUse(UploadApi());
      const resultPromise = api.upload();
      const pending = fetchTesting.expectOne('/api/uploads/1');

      expect(pending.request.method).toBe('PUT');
      expect(pending.request.body).toBeInstanceOf(Blob);
      expect(pending.request.body).not.toBe(
        JSON.stringify({ type: 'application/octet-stream' }),
      );

      pending.flush(null);
      await expect(resultPromise).resolves.toBeNull();
    });
  });
});
