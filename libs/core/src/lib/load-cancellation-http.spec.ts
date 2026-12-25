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
  respond: (body: unknown) => void;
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
        respond: (body) => resolve(new Response(JSON.stringify(body))),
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

  it('covers a named client, a POST, a delegated call and craftUntilSettled', async () => {
    const id = craftSignal(1);
    function* search(term: number) {
      return yield* CraftHttpClient.post(() => ({
        url: `/search/${term}`,
        payload: { term },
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
