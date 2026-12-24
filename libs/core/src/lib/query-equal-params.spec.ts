import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { signal } from './host/craft-compat';
import { query } from './query';

afterEach(() => {
  CraftTestBed.resetTestingModule();
});

async function settle() {
  CraftTestBed.tick();
  await Promise.resolve();
  CraftTestBed.tick();
}

describe('query equalParams', () => {
  it('rejects equalParams without identifier for a method query and for a text mode', () => {
    expect(() =>
      CraftTestBed.runInCraftContext(() =>
        craftUse(
          query('methodQuery', {
            method: (id: string) => ({ id }),
            equalParams: (a: { id: string }, b: { id: string }) =>
              a.id === b.id,
            loader: async ({ params }: { params: { id: string } }) => params,
          }),
        ),
      ),
    ).toThrowError(/equalParams.*identifier/);

    expect(() =>
      CraftTestBed.runInCraftContext(() =>
        craftUse(
          query('textMode', {
            // @ts-expect-error a text mode needs an identifier
            params: () => ({ id: 'a' }),
            equalParams: 'default',
            // @ts-expect-error same overload failure, reported on the loader
            loader: ({ params }) => ({ id: params.id }),
          }),
        ),
      ),
    ).toThrowError(/equalParams.*identifier/);
  });

  it('does not reload equal params of a query without identifier', async () => {
    const loader = vi.fn(async ({ params }: { params: { id: string } }) => ({
      id: params.id,
    }));
    const source = signal(0);
    CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('grouplessEqual', {
          params: () => {
            source();
            return { id: 'a' };
          },
          equalParams: (a: { id: string }, b: { id: string }) => a.id === b.id,
          loader,
        }),
      ),
    );
    await settle();
    source.set(1);
    await settle();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('compares only defined params, going idle and back', async () => {
    const loader = vi.fn(async ({ params }: { params: { id: string } }) => ({
      id: params.id,
    }));
    const source = signal<string | undefined>(undefined);
    CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('grouplessIdle', {
          params: () => {
            const id = source();
            return id ? { id } : undefined;
          },
          equalParams: (a: { id: string }, b: { id: string }) => a.id === b.id,
          loader,
        }),
      ),
    );
    const calls: number[] = [];
    for (const next of [undefined, 'a', 'a', 'b', undefined, 'b']) {
      source.set(next);
      await settle();
      calls.push(loader.mock.calls.length);
    }
    expect(calls).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it('consults a custom equalParams when an identifier is declared', async () => {
    const equalParams = vi.fn(
      (a: { id: string; v: number }, b: { id: string; v: number }) =>
        a.id === b.id && a.v === b.v,
    );
    const loader = vi.fn(({ params }: { params: { id: string } }) => ({
      id: params.id,
    }));
    const source = signal({ id: 'a', v: 1 });
    CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('withIdentifier', {
          params: source,
          identifier: (p) => p.id,
          equalParams,
          loader,
        }),
      ),
    );
    CraftTestBed.tick();
    await Promise.resolve();
    source.set({ id: 'a', v: 2 });
    CraftTestBed.tick();
    await Promise.resolve();
    expect(equalParams).toHaveBeenCalled();
  });
});
