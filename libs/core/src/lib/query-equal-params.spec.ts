import { afterEach, describe, expect, it, vi } from 'vitest';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { signal } from './host/craft-compat';
import { query } from './query';

afterEach(() => {
  CraftTestBed.resetTestingModule();
});

describe('query equalParams', () => {
  it('rejects equalParams without identifier, at the type level and at construction', () => {
    const equalParams = vi.fn(() => true);
    expect(() =>
      CraftTestBed.runInCraftContext(() =>
        craftUse(
          query('noIdentifier', {
            // @ts-expect-error equalParams is refused without an identifier
            params: () => ({ id: 'a' }),
            equalParams,
            // @ts-expect-error same overload failure, reported on the loader
            loader: ({ params }) => ({ id: params.id }),
          }),
        ),
      ),
    ).toThrowError(/equalParams.*identifier/);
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
