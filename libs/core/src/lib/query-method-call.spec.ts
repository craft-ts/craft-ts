import { afterEach, describe, expect, it } from 'vitest';
import { craftUse } from './craft-use';
import { CraftTestBed } from './host/craft-test-bed';
import { query } from './query';

afterEach(() => {
  CraftTestBed.resetTestingModule();
});

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a method query', () => {
  it('starts one load per call, content changed or not', async () => {
    const loaded: string[] = [];
    await CraftTestBed.runInCraftContext(async () => {
      const called = craftUse(
        query('onCall', {
          method: (id: string) => ({ id }),
          loader: async ({ params }) => {
            loaded.push(params.id);
            await wait(5);
            return { id: params.id };
          },
        }),
      );
      for (const id of ['a', 'a', 'b']) {
        called.call(id);
        await wait(10);
        expect(craftUse(called.status())).toBe('resolved');
      }
    });
    expect(loaded).toEqual(['a', 'a', 'b']);
  });
});
