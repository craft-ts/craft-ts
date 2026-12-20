import { afterEach, describe, expect, it } from 'vitest';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { signal } from './host/craft-compat';
import { query } from './query';

afterEach(() => {
  CraftTestBed.resetTestingModule();
});

const flush = async () => {
  CraftTestBed.tick();
  for (let i = 0; i < 10; i++) {
    await new Promise((done) => setTimeout(done, 0));
    CraftTestBed.tick();
  }
};

type Gate = { readonly resolve: () => void; readonly promise: Promise<void> };
const gate = (): Gate => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { resolve, promise };
};

/**
 * The type-level `reloading` obligation of a query run again (by its `method`,
 * or by a plain `params` function) rests on this runtime fact: the second run
 * keeps the previous value on screen while the resource is busy again, and the
 * `status` signal says `'reloading'` (not `'loading'`): a new run that keeps a
 * previous value is a reload. `isLoading` stays true. Without a kept value
 * (first load, `preservePreviousValue: () => false`) the status is `'loading'`.
 */
describe('a query run again keeps its previous value while it loads', () => {
  it('method called twice', async () => {
    const gates = new Map<string, Gate>([
      ['a', gate()],
      ['b', gate()],
    ]);
    const users = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('users', {
          method: (term: string) => term,
          loader: async ({ params }) => {
            await gates.get(params)!.promise;
            return [{ label: params }];
          },
        }),
      ),
    );
    craftUse(users.call('a'));
    await flush();
    expect(craftUse(users.status())).toBe('loading');
    gates.get('a')!.resolve();
    await flush();
    expect(craftUse(users.status())).toBe('resolved');

    craftUse(users.call('b'));
    await flush();
    expect(craftUse(users.status())).toBe('reloading');
    expect(craftUse(users.isLoading())).toBe(true);
    expect(craftUse(users.value())).toEqual([{ label: 'a' }]);
    gates.get('b')!.resolve();
    await flush();
    expect(craftUse(users.value())).toEqual([{ label: 'b' }]);
  });

  it('plain params function reading a signal', async () => {
    const term = signal('a');
    const gates = [gate(), gate()];
    let call = 0;
    const users = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('users', {
          params: () => term(),
          loader: async ({ params }) => {
            await gates[call++]!.promise;
            return [{ label: params }];
          },
        }),
      ),
    );
    await flush();
    gates[0]!.resolve();
    await flush();
    expect(craftUse(users.status())).toBe('resolved');

    term.set('b');
    await flush();
    expect(craftUse(users.status())).toBe('reloading');
    expect(craftUse(users.isLoading())).toBe(true);
    expect(craftUse(users.value())).toEqual([{ label: 'a' }]);
    gates[1]!.resolve();
    await flush();
    expect(craftUse(users.value())).toEqual([{ label: 'b' }]);
  });
});

describe('loading vs reloading when a run starts', () => {
  const setup = (preserve: boolean) => {
    const term = signal('a');
    const gates = [gate(), gate()];
    let call = 0;
    const users = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('users', {
          params: () => term(),
          preservePreviousValue: () => preserve,
          loader: async ({ params }) => {
            await gates[call++]!.promise;
            return [{ label: params }];
          },
        }),
      ),
    );
    return { term, gates, users };
  };

  it('first load stays loading', async () => {
    const { users } = setup(true);
    await flush();
    expect(craftUse(users.status())).toBe('loading');
    expect(craftUse(users.isLoading())).toBe(true);
  });

  it('a defaultValue is not a previous value', async () => {
    const users = CraftTestBed.runInCraftContext(() =>
      craftUse(
        query('users', {
          params: () => 'a',
          defaultValue: [] as { label: string }[],
          loader: async ({ params }) => {
            await new Promise(() => undefined);
            return [{ label: params }];
          },
        }),
      ),
    );
    await flush();
    expect(craftUse(users.status())).toBe('loading');
  });

  it('without preservePreviousValue the rerun stays loading', async () => {
    const { term, gates, users } = setup(false);
    await flush();
    gates[0]!.resolve();
    await flush();
    term.set('b');
    await flush();
    expect(craftUse(users.status())).toBe('loading');
    expect(craftUse(users.isLoading())).toBe(true);
  });
});
