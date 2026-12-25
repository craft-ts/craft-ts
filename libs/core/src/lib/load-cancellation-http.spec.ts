import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncProcess,
  CraftHttpClient,
  craftAwait,
  craftException,
  craftHttpClient,
  craftMethod,
  craftSignal,
  craftUntilSettled,
  craftUse,
  insertByIdentifierQuery,
  mutation,
  provideCraftHttpTrace,
  query,
  response,
} from '../index';
import { CraftTestBed } from '../testing';
import { createServerPlatform, provideCraftPlatform } from './craft-platform';

type Sent = {
  url: string;
  signal: AbortSignal | null | undefined;
  method: string | undefined;
  respond: (body: unknown, status?: number) => void;
  drop: () => void;
};

const sent: Sent[] = [];

// Behaves like `fetch`: nothing is sent for an aborted signal, and a request
// that is aborted while pending rejects.
beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const signal = init?.signal;
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise<Response>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason));
      sent.push({
        url: String(url),
        signal,
        method: init?.method,
        respond: (body, status = 200) =>
          resolve(new Response(JSON.stringify(body), { status })),
        drop: () => reject(new TypeError('fetch failed')),
      });
    });
  });
});
afterEach(() => {
  CraftTestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

const sentCount = (count: number) =>
  vi.waitFor(() => expect(sent).toHaveLength(count));
const aborted = () => sent.map(({ signal }) => signal?.aborted);
const settle = () => new Promise((resolve) => setTimeout(resolve));

const { ShopHttp } = craftHttpClient({
  name: 'ShopHttp',
  baseUrl: 'https://shop.test/v1',
});

type User = { id: number };

/** A query whose failures would all show: a rule answers any HTTP error. */
function userQuery(
  id: () => number,
  configSignal?: (abortSignal: AbortSignal) => AbortSignal,
  refused = vi.fn(),
) {
  return CraftTestBed.runInCraftContext(() =>
    craftUse(
      query(
        'userHttpQuery',
        {
          params: id,
          loader: function* ({ params, abortSignal }) {
            return yield* CraftHttpClient.get(() => ({
              url: `/users/${params}`,
              ...(configSignal ? { signal: configSignal(abortSignal) } : {}),
              success: response<User>(),
              exceptions: [
                function* ({ status }) {
                  refused(yield* status());
                  return craftException({ _tag: 'REFUSED' });
                },
              ],
            }));
          },
        },
        function* ({ reload, cancelLoading }) {
          yield* craftMethod('refetch', () => reload());
          yield* craftMethod('cancel', () => cancelLoading());
        },
      ),
    ),
  );
}

describe('load cancellation and CraftHttpClient in a query', () => {
  it('aborts the request of a superseded, reloaded or destroyed load', async () => {
    const id = craftSignal(1);
    const ref = userQuery(id);
    await sentCount(1);
    expect(aborted()).toEqual([false]);
    id.set(2);
    await sentCount(2);
    expect(aborted()).toEqual([true, false]);
    craftUse(ref.refetch());
    await sentCount(3);
    expect(aborted()).toEqual([true, true, false]);
    CraftTestBed.resetTestingModule();
    expect(aborted()).toEqual([true, true, true]);
  });

  it.each([
    ['nothing written', undefined],
    ['its abortSignal written', (abortSignal: AbortSignal) => abortSignal],
  ])(
    'surfaces no value, exception or error for an aborted request, %s',
    async (_, configSignal) => {
      const refused = vi.fn();
      const id = craftSignal(1);
      const ref = userQuery(id, configSignal, refused);
      await sentCount(1);
      id.set(2);
      await sentCount(2);
      await settle();
      expect(craftUse(ref.status())).toBe('loading');
      expect(craftUse(ref.hasException())).toBe(false);
      sent[1].respond({ id: 2 });
      await vi.waitFor(() => expect(craftUse(ref.status())).toBe('resolved'));
      expect(craftUse(ref.hasException())).toBe(false);
      expect(refused).not.toHaveBeenCalled();
    },
  );

  it('restores the previous state on cancelLoading()', async () => {
    const id = craftSignal(1);
    const ref = userQuery(id);
    await sentCount(1);
    sent[0].respond({ id: 1 });
    await vi.waitFor(() => expect(craftUse(ref.status())).toBe('resolved'));
    craftUse(ref.refetch());
    await sentCount(2);
    craftUse(ref.cancel());
    await settle();
    expect(aborted()).toEqual([false, true]);
    expect(craftUse(ref.status())).toBe('resolved');
    expect(craftUse(ref.value())).toEqual({ id: 1 });
    expect(craftUse(ref.hasException())).toBe(false);
  });

  it('aborts on either the signal of the config or the one of the load', async () => {
    const own = [new AbortController(), new AbortController()];
    const id = craftSignal(0);
    const ref = userQuery(id, () => own[id()].signal);
    await sentCount(1);
    id.set(1);
    await sentCount(2);
    expect(aborted()).toEqual([true, false]);
    own[1].abort();
    expect(aborted()).toEqual([true, true]);
    // The load is still wanted: its own signal fails it as before.
    await vi.waitFor(() => expect(craftUse(ref.status())).toBe('exception'));
  });

  it('does not send a request whose config signal is already aborted', async () => {
    const own = new AbortController();
    own.abort();
    const ref = userQuery(craftSignal(1), () => own.signal);
    await vi.waitFor(() => expect(craftUse(ref.status())).toBe('exception'));
    expect(sent).toHaveLength(0);
  });

  it('does not send a request run after its load was aborted', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ran = vi.fn();
    const id = craftSignal(1);
    CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('lateHttpQuery', {
          params: id,
          loader: function* ({ params }) {
            const request = yield* CraftHttpClient.get(() => ({
              url: `/users/${params}`,
              success: response<User>(),
            }));
            return yield* craftAwait(async () => {
              if (params === 1) await gate;
              ran(params);
              return request();
            });
          },
        }),
      ),
    );
    await vi.waitFor(() => expect(ran).not.toHaveBeenCalled());
    id.set(2);
    await sentCount(1);
    release();
    await vi.waitFor(() => expect(ran).toHaveBeenCalledWith(1));
    await settle();
    expect(sent.map(({ url }) => url)).toEqual(['/users/2']);
  });

  it('leaves a request kept after its load free of that load', async () => {
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'keptHttpQuery',
          {
            params: () => 1,
            loader: function* () {
              const request = yield* CraftHttpClient.get(() => ({
                url: '/more',
                success: response<User>(),
              }));
              return { again: () => request() };
            },
          },
          function* ({ reload }) {
            yield* craftMethod('refetch', () => reload());
          },
        ),
      ),
    );
    await vi.waitFor(() => expect(craftUse(ref.status())).toBe('resolved'));
    const kept = craftUse(ref.value())!.again;
    craftUse(ref.refetch());
    void kept();
    await sentCount(1);
    expect(sent[0].signal?.aborted ?? false).toBe(false);
  });

  it('covers a named client, a delegated call and craftUntilSettled', async () => {
    const id = craftSignal(1);
    function* search(term: number) {
      return yield* CraftHttpClient.get(() => ({
        url: `/search/${term}`,
        success: response<User>(),
      }));
    }
    CraftTestBed.runInCraftContext(() => {
      craftUse(
        query('namedHttpQuery', {
          params: id,
          loader: function* ({ params }) {
            return yield* ShopHttp.get(() => ({
              url: `/users/${params}`,
              success: response<User>(),
            }));
          },
        }),
      );
      craftUse(
        query('delegatedHttpQuery', {
          params: id,
          loader: function* ({ params }) {
            return yield* search(params);
          },
        }),
      );
      craftUse(
        query('settledHttpQuery', {
          params: id,
          loader: function* ({ params }) {
            return yield* craftUntilSettled(
              CraftHttpClient.get(() => ({
                url: `/settled/${params}`,
                success: response<User>(),
              })),
            );
          },
        }),
      );
    });
    await sentCount(3);
    id.set(2);
    await sentCount(6);
    expect(aborted()).toEqual([true, true, true, false, false, false]);
  });

  it('cuts no request that another load or another key still needs', async () => {
    const page = craftSignal(1);
    const other = craftSignal(1);
    CraftTestBed.runInCraftContext(() => {
      craftUse(
        query(
          'pagedHttpQuery',
          {
            params: page,
            identifier: (current: number) => String(current),
            loader: function* ({ params }) {
              return yield* CraftHttpClient.get(() => ({
                url: `/users/${params}`,
                success: response<User>(),
              }));
            },
          },
          insertByIdentifierQuery(function* ({ resource }) {
            yield* craftMethod('cancel', () => resource.cancelLoading());
          }),
        ),
      );
      craftUse(
        query('sameUrlHttpQuery', {
          params: other,
          loader: function* () {
            return yield* CraftHttpClient.get(() => ({
              url: '/users/1',
              success: response<User>(),
            }));
          },
        }),
      );
    });
    await sentCount(2);
    page.set(2);
    other.set(2);
    await sentCount(4);
    // The first key keeps its load; only the superseded query gave its up.
    expect(
      sent.map(({ url, signal }) => [url, signal?.aborted]).sort(),
    ).toEqual([
      ['/users/1', false],
      ['/users/1', false],
      ['/users/1', true],
      ['/users/2', false],
    ]);
  });

  it('lets an HTTP trace see the aborted request fail', async () => {
    const outcomes: string[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftHttpTrace(async (context, next) => {
          try {
            const result = await next();
            outcomes.push(`${context.url} answered`);
            return result;
          } catch (error) {
            outcomes.push(`${context.url} ${(error as Error).name}`);
            throw error;
          }
        }),
      ],
    });
    const id = craftSignal(1);
    userQuery(id);
    await sentCount(1);
    id.set(2);
    await sentCount(2);
    await settle();
    expect(outcomes).toEqual(['/users/1 AbortError']);
  });

  it('aborts when the server render gives its request up', async () => {
    const page = new AbortController();
    CraftTestBed.configureTestingModule({
      providers: [
        // No deferral of the queries: the request has to be pending.
        provideCraftPlatform({
          ...createServerPlatform({ signal: page.signal }),
          serverResources: undefined,
        }),
      ],
    });
    const ref = userQuery(() => 1);
    CraftTestBed.runInCraftContext(() => craftUse(ref.status()));
    await sentCount(1);
    page.abort();
    await settle();
    expect(aborted()).toEqual([true]);
    expect(craftUse(ref.hasException())).toBe(false);
  });
});

/** A query whose loader sends one request of `method`. */
function methodQuery(
  method: string,
  {
    client = CraftHttpClient,
    withSignal = false,
    refused = vi.fn(),
    id = craftSignal(1),
  }: {
    client?: typeof CraftHttpClient | typeof ShopHttp;
    withSignal?: boolean;
    refused?: (status: number) => void;
    id?: ReturnType<typeof craftSignal<number>>;
  } = {},
) {
  const ref = CraftTestBed.runInCraftContext(() =>
    craftUse(
      query(
        'methodHttpQuery',
        {
          params: id,
          loader: function* ({ params, abortSignal }) {
            return yield* client.request(() => ({
              url: `/users/${params}`,
              method,
              ...(withSignal ? { signal: abortSignal } : {}),
              success: response<User>(),
              exceptions: [
                function* ({ status }) {
                  refused(yield* status());
                  return craftException({ _tag: 'REFUSED' });
                },
              ],
            }));
          },
        },
        function* ({ reload, cancelLoading }) {
          yield* craftMethod('refetch', () => reload());
          yield* craftMethod('cancel', () => cancelLoading());
        },
      ),
    ),
  );
  return { ref, id, cancel: () => craftUse(ref.cancel()) };
}

type Load = {
  id: ReturnType<typeof craftSignal<number>>;
  cancel: () => unknown;
};

/** The three ways to give up the first load, and what `fetch` then holds. */
const abandonments = [
  [
    'a superseded load',
    async ({ id }: Load) => {
      id.set(2);
      await sentCount(2);
    },
  ],
  [
    'cancelLoading()',
    async ({ cancel }: Load) => {
      cancel();
      await settle();
    },
  ],
  [
    'a destroyed owner',
    async () => {
      CraftTestBed.resetTestingModule();
    },
  ],
] as const;

const firstAborted = () => sent[0].signal?.aborted ?? false;

describe.each([
  ['CraftHttpClient', CraftHttpClient],
  ['a named client', ShopHttp],
])('load cancellation and the method of the request, %s', (_, client) => {
  describe.each(abandonments)('on %s', (_name, abandon) => {
    it.each(['GET', 'HEAD', 'get', 'head'])(
      'aborts a request of method %s',
      async (method) => {
        const query = methodQuery(method, { client });
        await sentCount(1);
        await abandon(query);
        expect(firstAborted()).toBe(true);
      },
    );

    // The types require `method`: only a JavaScript caller leaves it out.
    it('aborts a request whose method is left out', async () => {
      const id = craftSignal(1);
      const ref = CraftTestBed.runInCraftContext(() =>
        craftUse(
          query(
            'leftOutMethodQuery',
            {
              params: id,
              loader: function* ({ params }) {
                // @ts-expect-error `method` is missing on purpose.
                return yield* client.request(() => ({
                  url: `/users/${params}`,
                  success: response<User>(),
                }));
              },
            },
            function* ({ reload, cancelLoading }) {
              yield* craftMethod('refetch', () => reload());
              yield* craftMethod('cancel', () => cancelLoading());
            },
          ),
        ),
      );
      await sentCount(1);
      await abandon({ id, cancel: () => craftUse(ref.cancel()) });
      expect(sent[0].method).toBe('GET');
      expect(firstAborted()).toBe(true);
    });

    it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post', 'delete'])(
      'leaves a %s alone',
      async (method) => {
        const query = methodQuery(method, { client });
        await sentCount(1);
        await abandon(query);
        expect(sent[0].method).toBe(method.toUpperCase());
        expect(firstAborted()).toBe(false);
      },
    );

    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
      'aborts a %s written with signal: abortSignal, without an exception',
      async (method) => {
        const refused = vi.fn();
        const query = methodQuery(method, {
          client,
          withSignal: true,
          refused,
        });
        await sentCount(1);
        await abandon(query);
        await settle();
        expect(firstAborted()).toBe(true);
        expect(refused).not.toHaveBeenCalled();
      },
    );
  });
});

describe('load cancellation and a write sent from a query', () => {
  const lateAnswers = [
    ['answers', (request: Sent) => request.respond({ id: 1 })],
    ['is refused', (request: Sent) => request.respond({ message: 'no' }, 409)],
    ['fails', (request: Sent) => request.drop()],
  ] as const;

  it.each(lateAnswers)(
    'publishes nothing when its superseded POST %s late',
    async (_, answer) => {
      const query = methodQuery('POST');
      await sentCount(1);
      query.id.set(2);
      await sentCount(2);
      answer(sent[0]);
      await settle();
      await settle();
      expect(craftUse(query.ref.status())).toBe('loading');
      expect(craftUse(query.ref.hasValue())).toBe(false);
      expect(craftUse(query.ref.hasException())).toBe(false);
    },
  );

  it.each(lateAnswers)(
    'keeps the restored value when its cancelled POST %s late',
    async (_, answer) => {
      const query = methodQuery('POST');
      await sentCount(1);
      sent[0].respond({ id: 1 });
      await vi.waitFor(() =>
        expect(craftUse(query.ref.status())).toBe('resolved'),
      );
      craftUse(query.ref.refetch());
      await sentCount(2);
      craftUse(query.ref.cancel());
      answer(sent[1]);
      await settle();
      await settle();
      expect(craftUse(query.ref.status())).toBe('resolved');
      expect(craftUse(query.ref.value())).toEqual({ id: 1 });
      expect(craftUse(query.ref.hasException())).toBe(false);
    },
  );

  it('lets an HTTP trace see how the abandoned POST really ended', async () => {
    const outcomes: string[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        provideCraftHttpTrace(async (context, next) => {
          try {
            const result = await next();
            outcomes.push(`${context.url} answered`);
            return result;
          } catch (error) {
            outcomes.push(`${context.url} ${(error as Error).name}`);
            throw error;
          }
        }),
      ],
    });
    const query = methodQuery('POST');
    await sentCount(1);
    query.id.set(2);
    await sentCount(2);
    sent[0].respond({ id: 1 });
    await settle();
    expect(outcomes).toEqual(['/users/1 answered']);
  });

  it('still sends a POST run after its load was abandoned, and publishes nothing of it', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const id = craftSignal(1);
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('lateWriteQuery', {
          params: id,
          loader: function* ({ params }) {
            const request = yield* CraftHttpClient.post(() => ({
              url: `/orders/${params}`,
              payload: {},
              success: response<User>(),
            }));
            return yield* craftAwait(async () => {
              if (params === 1) await gate;
              return request();
            });
          },
        }),
      ),
    );
    await settle();
    id.set(2);
    await sentCount(1);
    release();
    await sentCount(2);
    sent[1].respond({ id: 1 });
    await settle();
    expect(sent.map(({ url }) => url)).toEqual(['/orders/2', '/orders/1']);
    expect(craftUse(ref.status())).toBe('loading');
    expect(craftUse(ref.hasValue())).toBe(false);
  });
});

describe('load cancellation and CraftHttpClient outside a query', () => {
  it('does not abort the request of a mutation or an asyncProcess', async () => {
    const [save, load] = CraftTestBed.runInCraftContext(
      () =>
        [
          craftUse(
            mutation('plainHttpMutation', {
              method: (id: number) => id,
              loader: function* ({ params }) {
                return yield* CraftHttpClient.post(() => ({
                  url: `/save/${params}`,
                  payload: {},
                  success: response<User>(),
                }));
              },
            }),
          ),
          craftUse(
            asyncProcess('plainHttpProcess', {
              method: (id: number) => id,
              loader: function* ({ params }) {
                return yield* CraftHttpClient.get(() => ({
                  url: `/load/${params}`,
                  success: response<User>(),
                }));
              },
            }),
          ),
        ] as const,
    );
    craftUse(save.mutate(1));
    craftUse(load.method(1));
    await sentCount(2);
    craftUse(save.mutate(2));
    craftUse(load.method(2));
    await sentCount(4);
    CraftTestBed.resetTestingModule();

    expect(sent.map(({ signal }) => signal)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
