import { describe, expect, it } from 'vitest';
import {
  CraftReactiveCycleError,
  ɵCraftInputSlots,
  ɵCraftOwnedEffect,
  craftBatch,
  craftComputed,
  craftSignal,
  craftWatch,
} from './craft-signal';

function owned(body: () => void): ɵCraftOwnedEffect {
  const effect = new ɵCraftOwnedEffect();
  effect.ɵstart(body);
  return effect;
}

/** An effect and the values it saw, one per run. */
function reader<T>(read: () => T) {
  const seen: T[] = [];
  const effect = owned(() => void seen.push(read()));
  return { seen, effect };
}

const holdsNode = (effect: ɵCraftOwnedEffect) =>
  (effect as unknown as { stop: unknown }).stop !== undefined;

const subscribers = (slots: ɵCraftInputSlots, index: number) =>
  (slots as unknown as { readers?: (Set<unknown> | undefined)[] }).readers?.[
    index
  ]?.size ?? 0;

describe('input slots', () => {
  it('wakes a reader that holds no kernel node', () => {
    const slots = new ɵCraftInputSlots(['a']);
    const { seen, effect } = reader(() => slots.readSlot(0));
    expect(holdsNode(effect)).toBe(false);

    slots.writeSlot(0, 'b');
    slots.writeSlot(0, 'c');
    slots.writeSlot(0, 'd');

    expect(seen).toEqual(['a', 'b', 'c', 'd']);
    expect(holdsNode(effect)).toBe(false);
    expect(slots.peekSlot(0)).toBe('d');
  });

  it('wakes only the readers of the slot written, when its value changes', () => {
    const slots = new ɵCraftInputSlots([1, 1]);
    const first = reader(() => slots.readSlot(0));
    const second = reader(() => slots.readSlot(1));
    const peeker = reader(() => slots.peekSlot(0));

    slots.writeSlot(0, 2);
    slots.writeSlot(0, 2);

    expect(first.seen).toEqual([1, 2]);
    expect(second.seen).toEqual([1]);
    expect(peeker.seen).toEqual([1]);
  });

  it('wakes readers in the order they first read the slot', () => {
    const slots = new ɵCraftInputSlots([0]);
    const tick = craftSignal(0);
    const journal: string[] = [];
    owned(() => journal.push(`released:${slots.readSlot(0)}`));
    owned(() => journal.push(`live:${slots.readSlot(0)}:${tick()}`));
    owned(() => journal.push(`last:${slots.readSlot(0)}`));
    journal.length = 0;

    slots.writeSlot(0, 1);
    expect(journal).toEqual(['released:1', 'live:1:0', 'last:1']);

    journal.length = 0;
    tick.set(1);
    slots.writeSlot(0, 2);
    expect(journal).toEqual(['live:1:1', 'released:2', 'live:2:1', 'last:2']);
  });

  it('runs a reader once for a batch, whatever it read of it', () => {
    const slots = new ɵCraftInputSlots([1, 10]);
    const tick = craftSignal(100);
    const released = reader(
      () => (slots.readSlot(0) as number) + (slots.readSlot(1) as number),
    );
    const live = reader(
      () =>
        (slots.readSlot(0) as number) + (slots.readSlot(1) as number) + tick(),
    );

    craftBatch(() => {
      slots.writeSlot(0, 2);
      slots.writeSlot(1, 20);
    });
    craftBatch(() => {
      tick.set(200);
      slots.writeSlot(0, 3);
    });
    craftBatch(() => {
      slots.writeSlot(0, 4);
      tick.set(300);
    });

    expect(released.seen).toEqual([11, 22, 23, 24]);
    expect(live.seen).toEqual([111, 122, 223, 324]);
  });

  it('keeps a computed and a watcher up to date through one cell', () => {
    const slots = new ɵCraftInputSlots([1]);
    const double = craftComputed(() => (slots.readSlot(0) as number) * 2);
    const watched: unknown[] = [];
    const watcher = craftWatch(() => void watched.push(slots.readSlot(0)));
    const through = reader(double);
    const direct = reader(() => slots.readSlot(0));

    slots.writeSlot(0, 2);
    craftBatch(() => slots.writeSlot(0, 3));

    expect(watched).toEqual([1, 2, 3]);
    expect(through.seen).toEqual([2, 4, 6]);
    expect(holdsNode(through.effect)).toBe(true);
    expect(direct.seen).toEqual([1, 2, 3]);
    expect(holdsNode(direct.effect)).toBe(false);
    watcher.destroy();
  });

  it('follows a signal put in a slot, and lets go of the node again', () => {
    const slots = new ɵCraftInputSlots(['constant']);
    const { seen, effect } = reader(() => {
      const value = slots.readSlot(0);
      return typeof value === 'function' ? (value as () => unknown)() : value;
    });
    const source = craftSignal('first');

    slots.writeSlot(0, source);
    expect(holdsNode(effect)).toBe(true);
    source.set('second');
    slots.writeSlot(0, 'constant again');
    expect(holdsNode(effect)).toBe(false);
    source.set('third');

    expect(seen).toEqual(['constant', 'first', 'second', 'constant again']);
  });

  it('forgets a destroyed reader, woken or not', () => {
    const slots = new ɵCraftInputSlots([0]);
    const tick = craftSignal(0);
    const released = reader(() => slots.readSlot(0));
    const live = reader(() => `${slots.readSlot(0)}:${tick()}`);

    released.effect.destroy();
    live.effect.destroy();
    slots.writeSlot(0, 1);
    tick.set(1);

    expect(released.seen).toEqual([0]);
    expect(live.seen).toEqual(['0:0']);
    expect(subscribers(slots, 0)).toBe(0);
  });

  it('does not run a queued reader destroyed by the one before it', () => {
    const slots = new ɵCraftInputSlots([0]);
    const next: ɵCraftOwnedEffect[] = [];
    owned(() => {
      if (slots.readSlot(0) === 1) next[0]?.destroy();
    });
    const seen: unknown[] = [];
    next.push(owned(() => void seen.push(slots.readSlot(0))));

    slots.writeSlot(0, 1);

    expect(seen).toEqual([0]);
  });

  it('runs the other readers when one fails, then raises', () => {
    const slots = new ɵCraftInputSlots([0]);
    const tick = craftSignal(0);
    const failing = (read: () => unknown) => () => {
      if (read() === 1) throw new Error('broken');
    };
    owned(failing(() => slots.readSlot(0)));
    owned(failing(() => (tick(), slots.readSlot(0))));
    const after = reader(() => slots.readSlot(0));

    expect(() => slots.writeSlot(0, 1)).toThrow(AggregateError);
    expect(after.seen).toEqual([0, 1]);
    expect(() => craftBatch(() => slots.writeSlot(0, 2))).not.toThrow();
    expect(after.seen).toEqual([0, 1, 2]);
  });

  it('does not wake for a slot the latest run no longer reads', () => {
    const slots = new ɵCraftInputSlots([true, 'b', 'c']);
    const released = reader(() =>
      slots.readSlot(0) ? slots.readSlot(1) : slots.readSlot(2),
    );
    const tick = craftSignal(0);
    const live = reader(
      () => (tick(), slots.readSlot(0) ? slots.readSlot(1) : slots.readSlot(2)),
    );

    slots.writeSlot(0, false);
    slots.writeSlot(1, 'unread');
    slots.writeSlot(2, 'C');

    expect(released.seen).toEqual(['b', 'c', 'C']);
    expect(live.seen).toEqual(['b', 'c', 'C']);
    expect(subscribers(slots, 1)).toBe(0);
  });

  it('keeps one subscription per reader, however often it runs', () => {
    const slots = new ɵCraftInputSlots([0]);
    const tick = craftSignal(0);
    reader(() => `${slots.readSlot(0)}${slots.readSlot(0)}${tick()}`);

    for (let index = 1; index <= 10; index++) tick.set(index);

    expect(subscribers(slots, 0)).toBe(1);
  });

  it('stops a reader that writes the slot it reads', () => {
    const slots = new ɵCraftInputSlots([0]);
    let runs = 0;
    const loop = () => {
      const current = slots.readSlot(0) as number;
      // Above the guard: without it the test would hang, not fail.
      if (++runs < 500) slots.writeSlot(0, current + 1);
    };

    expect(() => owned(loop)).toThrow(CraftReactiveCycleError);
    expect(runs).toBeLessThan(500);
    expect(subscribers(slots, 0)).toBe(0);
  });

  it.each(['released', 'live'])(
    'stops two %s readers that write what the other reads',
    (kind) => {
      const slots = new ɵCraftInputSlots([0, 0]);
      const other = craftSignal(0);
      let runs = 0;
      const relay = (from: number, to: number) => () => {
        if (kind === 'live') other();
        const current = slots.readSlot(from) as number;
        if (current && ++runs < 500) slots.writeSlot(to, current + 1);
      };
      owned(relay(0, 1));
      owned(relay(1, 0));

      expect(() => slots.writeSlot(0, 1)).toThrow(
        expect.objectContaining({ code: 'CRAFT_REACTIVE_CYCLE' }),
      );
      expect(runs).toBeLessThan(500);
    },
  );

  it('keeps a reader that failed its first run waiting for a write', () => {
    const slots = new ɵCraftInputSlots(['bad']);
    const seen: unknown[] = [];
    const failures: unknown[] = [];
    owned(() => {
      try {
        const value = slots.readSlot(0);
        if (value === 'bad') throw new Error('not yet');
        seen.push(value);
      } catch (error) {
        failures.push(error);
      }
    });

    slots.writeSlot(0, 'good');

    expect(failures).toHaveLength(1);
    expect(seen).toEqual(['good']);
  });

  it('leaves no subscription behind a first run that throws', () => {
    const slots = new ɵCraftInputSlots([0]);
    const tick = craftSignal(0);
    let runs = 0;

    expect(() =>
      owned(() => {
        runs++;
        slots.readSlot(0);
        tick();
        throw new Error('broken');
      }),
    ).toThrow('broken');
    slots.writeSlot(0, 1);
    tick.set(1);

    expect(runs).toBe(1);
    expect(subscribers(slots, 0)).toBe(0);
  });
});
