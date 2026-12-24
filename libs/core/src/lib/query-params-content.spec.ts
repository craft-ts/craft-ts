import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftMethod } from './craft-method';
import { craftUse } from './craft-use';
import { signal } from './host/craft-compat';
import { CraftTestBed } from './host/craft-test-bed';
import { query } from './query';
import { signalSource } from './signal-source';

afterEach(() => {
  CraftTestBed.resetTestingModule();
});

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** Past this, a loop is proved: the loader stops feeding it. */
const CEILING = 60;

describe('query params are compared by content', () => {
  it.each([true, false])(
    'does not restart itself when its loader writes a state its params read (preservePreviousValue: %s)',
    async (preserve) => {
      let loads = 0;
      await CraftTestBed.runInCraftContext(async () => {
        const stored = signal({ shop: 's1' });
        const orders = craftUse(
          query('orders', {
            params: () => ({ shop: stored().shop }),
            preservePreviousValue: () => preserve,
            loader: async ({ params }) => {
              loads += 1;
              if (loads < CEILING) stored.set({ shop: params.shop });
              return { shop: params.shop };
            },
          }),
        );
        await wait(20);
        expect(craftUse(orders.status())).toBe('resolved');
      });
      expect(loads).toBe(1);
    },
  );

  it('loads again when the content changes, and on reload()', async () => {
    const loaded: number[] = [];
    await CraftTestBed.runInCraftContext(async () => {
      const page = signal({ index: 1 });
      const list = craftUse(
        query(
          'list',
          {
            params: () => ({ page: page().index, sort: ['name'] }),
            loader: async ({ params }) => {
              loaded.push(params.page);
              return { page: params.page };
            },
          },
          function* ({ reload }) {
            yield* craftMethod('reload', () => reload());
          },
        ),
      );
      await wait();
      page.set({ index: 1 });
      await wait();
      page.set({ index: 2 });
      await wait();
      craftUse(list.reload());
      await wait();
    });
    expect(loaded).toEqual([1, 2, 2]);
  });

  it('gives back the comparison by reference with equalParams: Object.is', async () => {
    const loader = vi.fn(async () => ({ ok: true }));
    await CraftTestBed.runInCraftContext(async () => {
      const tick = signal(0);
      craftUse(
        query('polled', {
          params: () => {
            tick();
            return { all: true };
          },
          equalParams: Object.is,
          loader,
        }),
      );
      await wait();
      tick.set(1);
      await wait();
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('loads at each emission of a source, content unchanged', async () => {
    const loader = vi.fn(async () => ({ ok: true }));
    await CraftTestBed.runInCraftContext(async () => {
      const source = signalSource<{ id: string }>('source');
      craftUse(query('onSource', { method: source, loader }));
      for (let emission = 0; emission < 3; emission += 1) {
        source.set({ id: 'a' });
        await wait();
      }
    });
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it('keeps equalParams on a source', async () => {
    const loader = vi.fn(async () => ({ ok: true }));
    await CraftTestBed.runInCraftContext(async () => {
      const source = signalSource<{ id: string }>('source');
      craftUse(
        query('onSource', {
          method: source,
          equalParams: (a: { id: string }, b: { id: string }) => a.id === b.id,
          loader,
        }),
      );
      for (const id of ['a', 'a', 'b']) {
        source.set({ id });
        await wait();
      }
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
