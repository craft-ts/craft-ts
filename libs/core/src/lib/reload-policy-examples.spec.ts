// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  insertQueryCache,
  insertQueryPipe,
  insertReloadInterval,
  insertReloadOn,
  insertReloadOnFocus,
  insertReloadOnReconnect,
  insertReloadOnVisible,
  query,
  source$,
} from '../index';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';

// The shapes written in the JSDoc of the reload policies. A query without
// `params` (nor `method`) never leaves `idle`, so an example that omits it
// reloads nothing however its insertion is configured.

type Loader = () => Promise<number>;

const policies = {
  insertReloadOnFocus: (loader: Loader, params?: () => true) =>
    craftUse(query('todos', { params: params!, loader }, insertReloadOnFocus))
      .status,
  insertReloadOnReconnect: (loader: Loader, params?: () => true) =>
    craftUse(
      query(
        'todos',
        { params: params!, loader },
        insertQueryPipe(
          insertQueryCache({ staleTime: 30_000 }),
          insertReloadOnReconnect,
        ),
      ),
    ).status,
  insertReloadOnVisible: (loader: Loader, params?: () => true) =>
    craftUse(
      query(
        'todos',
        { params: params!, loader },
        insertQueryPipe(
          insertQueryCache({ staleTime: 30_000 }),
          insertReloadOnVisible,
        ),
      ),
    ).status,
  insertReloadOn: (loader: Loader, params?: () => true) =>
    craftUse(
      query(
        'stock',
        { params: params!, loader },
        insertReloadOn(craftUse(source$('orderPlaced'))),
      ),
    ).status,
  insertReloadInterval: (loader: Loader, params?: () => true) =>
    craftUse(
      query(
        'todos',
        { params: params!, loader },
        insertQueryPipe(
          insertQueryCache({ staleTime: 10_000 }),
          insertReloadInterval(30_000),
        ),
      ),
    ).status,
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  CraftTestBed.resetTestingModule();
});

describe.each(Object.entries(policies))('the %s example', (_, declare) => {
  async function run(params?: () => true) {
    const loader = vi.fn(async () => 1);
    const status = CraftTestBed.runInCraftContext(() =>
      declare(loader, params),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    return { calls: loader.mock.calls.length, status: craftUse(status()) };
  }

  it('never loads without params', async () => {
    expect(await run()).toEqual({ calls: 0, status: 'idle' });
  });

  it('loads with params: () => true', async () => {
    const { calls, status } = await run(() => true);

    expect(calls).toBeGreaterThan(0);
    expect(status).toBe('resolved');
  });
});
