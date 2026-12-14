import { describe, expect, expectTypeOf, it } from 'vitest';
import { CraftTestBed } from './host/craft-test-bed';
import { craftUse } from './craft-use';
import { on$ } from './on$';
import { sourceGroup$ } from './source$';
import { state } from './state';

type PatchBatch = readonly string[];

describe('sourceGroup$', () => {
  it('delivers each named emission as the same payload to one stream', () => {
    CraftTestBed.runInCraftContext(() => {
      const localPatches$ = sourceGroup$<PatchBatch>()('localPatches$', [
        'boxSelected',
        'boxMoved',
      ]);
      const received: PatchBatch[] = [];
      localPatches$.subscribe((patches) => received.push(patches));

      localPatches$.boxSelected(['select']);
      localPatches$.boxMoved(['move']);

      expect(received).toEqual([['select'], ['move']]);
      expect(localPatches$.value()).toEqual(['move']);
    });
  });

  it('feeds on$ listeners without any change on their side', () => {
    CraftTestBed.runInCraftContext(() => {
      const moves$ = sourceGroup$<number>()('moves$', ['dragged', 'nudged']);
      const position = craftUse(
        state('position', 0, function* ({ update }) {
          yield* on$(moves$, (by) => update((value) => value + by));
        }),
      );

      moves$.dragged(10);
      moves$.nudged(1);

      expect(craftUse(position())).toBe(11);
    });
  });

  it('exposes named emitters only, never a generic emit', () => {
    CraftTestBed.runInCraftContext(() => {
      const group$ = sourceGroup$<number>()('group$', ['one', 'two']);

      expectTypeOf(group$.one).toEqualTypeOf<(value: number) => void>();
      expectTypeOf(group$).not.toHaveProperty('emit');
      expect('emit' in group$).toBe(false);

      const readonly = group$.asReadonly();
      expectTypeOf(readonly).not.toHaveProperty('one');
      expect('one' in readonly).toBe(false);
    });
  });

  it('keeps stream operators and late-subscriber options of source$', () => {
    CraftTestBed.runInCraftContext(() => {
      const group$ = sourceGroup$<number>()('group$', ['first', 'second'], {
        replay: 1,
      });
      group$.first(1);
      group$.second(2);

      const late: number[] = [];
      group$.subscribe((value) => late.push(value));

      expect(late).toEqual([2]);
    });
  });

  it('rejects reserved and duplicate member names', () => {
    CraftTestBed.runInCraftContext(() => {
      // @ts-expect-error `emit` would bring back an anonymous emitter.
      expect(() => sourceGroup$<number>()('group$', ['emit'])).toThrow(
        "Invalid or duplicate member 'emit' in source group 'group$'.",
      );
      // @ts-expect-error `subscribe` belongs to the stream face.
      expect(() => sourceGroup$<number>()('group$', ['subscribe'])).toThrow(
        TypeError,
      );
      expect(() =>
        sourceGroup$<number>()('group$', ['moved', 'moved']),
      ).toThrow("Invalid or duplicate member 'moved'");
    });
  });
});
