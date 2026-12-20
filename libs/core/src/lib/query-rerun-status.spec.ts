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
 * keeps the previous value on screen while the resource is busy again. The
 * `status` signal itself says `'loading'` (a params/method run restarts the
 * load; only an explicit `reload()` says `'reloading'`): what the screen shows
 * is the previous value, which an `asyncStateNode` answers with `reloading`.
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
    expect(craftUse(users.status())).toBe('loading');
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
    expect(craftUse(users.status())).toBe('loading');
    expect(craftUse(users.value())).toEqual([{ label: 'a' }]);
    gates[1]!.resolve();
    await flush();
    expect(craftUse(users.value())).toEqual([{ label: 'b' }]);
  });
});
