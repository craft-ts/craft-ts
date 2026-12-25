import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  asyncProcess,
  craftAwait,
  craftClientMiddleware,
  craftHandshake,
  craftHandshakeMiddleware,
  craftMethod,
  craftSignal,
  craftUnique,
  craftUse,
  executeGeneratorCompatibleFactoryAsync,
  createServerFunctionClient,
  createServerFunctionFetchTransport,
  mutation,
  provideDefaultServerFunctionTransport,
  provideServerFunctionTransport,
  query,
  type ServerFunctionRequest,
  type ServerFunctionTransport,
} from '../index';
import { CraftTestBed } from '../testing';
import { clientContext, craftMiddleware, serverFunction } from '../server';
import type { StandardSchemaV1 } from './standard-schema';
import { CraftInjector, inject } from './host/craft-compat';
import { TemporalCancelledError } from './temporal-runtime';

const anySchema = <Value>(): StandardSchemaV1<Value, Value> => ({
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) => ({ value: value as Value }),
  },
});

const _load = serverFunction('cancel.load', anySchema<number>(), {
  exposure: 'client',
})
  .handler(({ input }) => input)
  .exposeErrors({});

const load = () =>
  createServerFunctionClient<typeof _load>(craftUnique('cancel.load'));

type Call = { request: ServerFunctionRequest; signal?: AbortSignal };

/** A transport that never answers, and rejects as `fetch` does on abort. */
function pendingTransport() {
  const calls: Call[] = [];
  const transport: ServerFunctionTransport = (request, signal) => {
    calls.push({ request, signal });
    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason));
    });
  };
  CraftTestBed.configureTestingModule({
    providers: [provideServerFunctionTransport(transport)],
  });
  return calls;
}

const callCount = (calls: readonly unknown[], count: number) =>
  vi.waitFor(() => expect(calls).toHaveLength(count));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const aborted = (calls: readonly Call[]) =>
  calls.map(({ signal }) => signal?.aborted);

afterEach(() => {
  CraftTestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

describe('server function called from a query', () => {
  it('aborts the superseded call, without surfacing anything', async () => {
    const calls = pendingTransport();
    const id = craftSignal(1);
    const client = load();
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'superseded',
          {
            params: id,
            loader: function* ({ params }) {
              return yield* client(params);
            },
          },
          function* ({ reload }) {
            yield* craftMethod('refetch', () => reload());
          },
        ),
      ),
    );
    await callCount(calls, 1);
    id.set(2);
    await callCount(calls, 2);
    expect(aborted(calls)).toEqual([true, false]);

    craftUse(ref.refetch());
    await callCount(calls, 3);
    expect(aborted(calls)).toEqual([true, true, false]);

    await settle();
    expect(craftUse(ref.status())).toBe('loading');
    expect(craftUse(ref.hasException())).toBe(false);

    CraftTestBed.resetTestingModule();
    expect(aborted(calls)).toEqual([true, true, true]);
  });

  it('restores the previous state when the load is cancelled', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    CraftTestBed.configureTestingModule({
      providers: [
        provideServerFunctionTransport((request, signal) => {
          signals.push(signal);
          return signals.length === 1
            ? request.input
            : new Promise((_resolve, reject) =>
                signal?.addEventListener('abort', () => reject(signal.reason)),
              );
        }),
      ],
    });
    const client = load();
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'cancelled',
          {
            params: () => 1,
            loader: function* ({ params }) {
              return yield* client(params);
            },
          },
          function* ({ reload }) {
            yield* craftMethod('refetch', () => reload());
          },
        ),
      ),
    );
    await vi.waitFor(() => expect(craftUse(ref.status())).toBe('resolved'));
    craftUse(ref.refetch());
    await callCount(signals, 2);
    craftUse(ref.cancelLoading());
    await settle();

    expect(signals[1]?.aborted).toBe(true);
    expect(craftUse(ref.status())).toBe('resolved');
    expect(craftUse(ref.value())).toBe(1);
    expect(craftUse(ref.hasException())).toBe(false);
  });

  it('gives the signal of the load to fetch, with the fetch transport', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const pendingFetch = (_url: unknown, init?: RequestInit) => {
      signals.push(init?.signal);
      return new Promise<Response>(() => undefined);
    };
    const id = craftSignal(1);
    for (const provider of [
      provideServerFunctionTransport(
        createServerFunctionFetchTransport({
          endpoint: '/functions',
          fetch: pendingFetch,
        }),
      ),
      provideDefaultServerFunctionTransport(),
    ]) {
      vi.stubGlobal('fetch', pendingFetch);
      signals.length = 0;
      id.set(1);
      CraftTestBed.configureTestingModule({ providers: [provider] });
      const client = load();
      CraftTestBed.runInCraftContext(() =>
        craftUse(
          query('fetched', {
            params: id,
            loader: function* ({ params }) {
              return yield* client(params);
            },
          }),
        ),
      );
      await callCount(signals, 1);
      id.set(2);
      await callCount(signals, 2);
      expect(signals.map((signal) => signal?.aborted)).toEqual([true, false]);
      CraftTestBed.resetTestingModule();
      expect(signals[1]?.aborted).toBe(true);
    }
  });

  it('keeps a transport that only takes the request working', async () => {
    CraftTestBed.configureTestingModule({
      providers: [provideServerFunctionTransport((request) => request.input)],
    });
    const client = load();
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('oneArgument', {
          params: () => 7,
          loader: function* ({ params }) {
            return yield* client(params);
          },
        }),
      ),
    );
    await vi.waitFor(() => expect(craftUse(ref.value())).toBe(7));
  });

  it('sends nothing with a signal already aborted before the request', async () => {
    const calls = pendingTransport();
    const client = load();
    const controller = new AbortController();
    controller.abort();
    const injector = CraftTestBed.runInCraftContext(() =>
      inject(CraftInjector),
    );

    await expect(
      executeGeneratorCompatibleFactoryAsync({
        factory: function* () {
          return yield* client(1);
        },
        thisArg: undefined,
        getInjector: () => injector,
        args: [],
        invalidYieldErrorMessage: 'invalid',
        abortSignal: controller.signal,
      }),
    ).rejects.toThrow(TemporalCancelledError);
    expect(calls).toEqual([]);
  });
});

const who = craftHandshake('cancel.who', anySchema<{ userId: string }>());
const identity = craftMiddleware('cancel.identity')
  .pipe(clientContext(who))
  .server(function* () {
    return { value: null, context: {} };
  });
const _personal = serverFunction('cancel.personal', anySchema<number>(), {
  exposure: 'client',
})
  .use(identity)
  .handler(({ input }) => input)
  .exposeErrors({});

describe('server function with client middleware', () => {
  it('aborts the call, and sends nothing for a load superseded mid-chain', async () => {
    const calls = pendingTransport();
    const gates: (() => void)[] = [];
    const client = createServerFunctionClient<typeof _personal>(
      craftUnique('cancel.personal'),
    ).pipe(
      craftClientMiddleware(
        craftHandshakeMiddleware(who, function* () {
          yield* craftAwait(
            new Promise<void>((resolve) => gates.push(resolve)),
          );
          return { userId: 'u-1' };
        }),
      ),
    );
    const id = craftSignal(1);
    CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('personal', {
          params: id,
          loader: function* ({ params }) {
            return yield* client(params);
          },
        }),
      ),
    );
    await callCount(gates, 1);
    id.set(2);
    await callCount(gates, 2);
    gates[0]();
    gates[1]();
    await callCount(calls, 1);
    await settle();
    expect(calls.map(({ request }) => request.input)).toEqual([2]);

    id.set(3);
    expect(aborted(calls)).toEqual([true]);
  });
});

describe('server function called from a write', () => {
  it('does not abort it, for a mutation nor for an asyncProcess', async () => {
    const calls = pendingTransport();
    const client = load();
    const [save, run] = CraftTestBed.runInCraftContext(
      () =>
        [
          craftUse(
            mutation('write', {
              method: (id: number) => id,
              loader: function* ({ params }) {
                return yield* client(params);
              },
            }),
          ),
          craftUse(
            asyncProcess('process', {
              method: (id: number) => id,
              loader: function* ({ params }) {
                return yield* client(params);
              },
            }),
          ),
        ] as const,
    );
    craftUse(save.mutate(1));
    craftUse(run.method(2));
    await callCount(calls, 2);
    craftUse(save.mutate(3));
    craftUse(run.method(4));
    await callCount(calls, 4);
    CraftTestBed.resetTestingModule();

    expect(aborted(calls)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
