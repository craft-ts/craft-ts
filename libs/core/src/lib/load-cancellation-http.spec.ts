import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asyncProcess,
  CraftHttpClient,
  craftMethod,
  craftSignal,
  craftUse,
  mutation,
  query,
  response,
} from '../index';
import { CraftTestBed } from '../testing';

type Sent = { url: string; signal: AbortSignal | null | undefined };

const sent: Sent[] = [];

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    sent.push({ url: String(url), signal: init?.signal });
    return new Promise<Response>(() => undefined);
  });
});
afterEach(() => {
  CraftTestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

const sentCount = (count: number) =>
  vi.waitFor(() => expect(sent).toHaveLength(count));

// A CraftHttpClient request only carries the signal that its config names.
describe('load cancellation and CraftHttpClient', () => {
  it('does not abort the request of a query on its own', async () => {
    const id = craftSignal(1);
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'plainHttpQuery',
          {
            params: id,
            loader: function* ({ params }) {
              return yield* CraftHttpClient.get(() => ({
                url: `/users/${params}`,
                success: response<{ id: number }>(),
              }));
            },
          },
          function* ({ reload }) {
            yield* craftMethod('refetch', () => reload());
          },
        ),
      ),
    );
    await sentCount(1);
    id.set(2);
    await sentCount(2);
    craftUse(ref.refetch());
    await sentCount(3);
    CraftTestBed.resetTestingModule();

    expect(sent.map(({ signal }) => signal)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('aborts the request of a query that passes its abortSignal', async () => {
    const id = craftSignal(1);
    const ref = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query(
          'signalHttpQuery',
          {
            params: id,
            loader: function* ({ params, abortSignal }) {
              return yield* CraftHttpClient.get(() => ({
                url: `/users/${params}`,
                signal: abortSignal,
                success: response<{ id: number }>(),
              }));
            },
          },
          function* ({ reload }) {
            yield* craftMethod('refetch', () => reload());
          },
        ),
      ),
    );
    await sentCount(1);
    id.set(2);
    await sentCount(2);
    expect(sent.map(({ signal }) => signal?.aborted)).toEqual([true, false]);
    craftUse(ref.refetch());
    await sentCount(3);
    expect(sent.map(({ signal }) => signal?.aborted)).toEqual([
      true,
      true,
      false,
    ]);
    CraftTestBed.resetTestingModule();
    expect(sent[2].signal?.aborted).toBe(true);
  });

  it('does not abort the request of a mutation or an asyncProcess on its own', async () => {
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
                  success: response<{ id: number }>(),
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
                  success: response<{ id: number }>(),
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
