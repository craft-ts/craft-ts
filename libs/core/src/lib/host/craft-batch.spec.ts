import { describe, expect, it, vi } from 'vitest';
import {
  craftBatch,
  craftComputed,
  craftSignal,
  craftWatch,
} from './craft-signal';

// What craftBatch guarantees, and what it does not. These are the facts a caller has
// to rely on when deciding to group writes (see docs/engine/batched-writes.md).
describe('craftBatch', () => {
  it('lets the code inside read what it has just written, signals and computeds alike', () => {
    const count = craftSignal(1);
    const double = craftComputed(() => count() * 2);
    let readInside: [number, number] | undefined;

    craftBatch(() => {
      count.set(5);
      readInside = [count(), double()];
    });

    expect(readInside).toEqual([5, 10]);
  });

  it('wakes the effects once, after the last write, never between two of them', () => {
    const first = craftSignal(0);
    const second = craftSignal(0);
    const seen: string[] = [];
    const watch = craftWatch(() => {
      seen.push(`${first()}/${second()}`);
    });
    seen.length = 0;

    craftBatch(() => {
      first.set(1);
      expect(seen).toEqual([]);
      second.set(1);
      expect(seen).toEqual([]);
    });

    expect(seen).toEqual(['1/1']);
    watch.destroy();
  });

  it('only the outermost batch publishes: nested ones join it', () => {
    const value = craftSignal(0);
    const seen: number[] = [];
    const watch = craftWatch(() => {
      seen.push(value());
    });
    seen.length = 0;

    craftBatch(() => {
      craftBatch(() => value.set(1));
      expect(seen).toEqual([]);
      value.set(2);
    });

    expect(seen).toEqual([2]);
    watch.destroy();
  });

  it('keeps the writes already made when the callback throws, publishes them once, and rethrows', () => {
    const first = craftSignal(0);
    const second = craftSignal(0);
    const seen: string[] = [];
    const watch = craftWatch(() => {
      seen.push(`${first()}/${second()}`);
    });
    seen.length = 0;

    expect(() =>
      craftBatch(() => {
        first.set(1);
        throw new Error('boom');
      }),
    ).toThrow('boom');

    // No rollback: the first write stands, and the effect saw the half-written state
    // once, at the end. The caller must not leave a batch in the middle of a pair.
    expect(first()).toBe(1);
    expect(second()).toBe(0);
    expect(seen).toEqual(['1/0']);

    // The batch was closed: the next write publishes at once again.
    second.set(1);
    expect(seen).toEqual(['1/0', '1/1']);
    watch.destroy();
  });

  it('returns what the callback returns', () => {
    expect(craftBatch(() => 42)).toBe(42);
  });

  it('closes the batch when an effect throws as it publishes, and the effects queued behind it still run', () => {
    const value = craftSignal(0);
    const behind: number[] = [];
    const boom = craftWatch(() => {
      if (value() === 1) throw new Error('effect failed');
    });
    const queuedBehind = craftWatch(() => {
      behind.push(value());
    });
    behind.length = 0;

    // The failure is re-raised at the end of the batch, once the publication is over.
    expect(() => craftBatch(() => value.set(1))).toThrow('effect failed');
    expect(behind).toEqual([1]);

    // The batch depth was restored: the next write publishes straight away, and the
    // effect that failed runs again.
    value.set(2);
    expect(behind).toEqual([1, 2]);
    boom.destroy();
    queuedBehind.destroy();
  });

  it('does not republish a batch whose net result is the original value', () => {
    const value = craftSignal(0);
    const seen: number[] = [];
    const watch = craftWatch(() => {
      seen.push(value());
    });

    craftBatch(() => {
      value.set(1);
      value.set(0);
    });
    expect(seen).toEqual([0]);

    craftBatch(() => {
      craftBatch(() => value.set(2));
      value.set(0);
    });
    expect(seen).toEqual([0]);

    craftBatch(() => {
      value.set(1);
      value.set(0);
      value.set(3);
    });
    expect(seen).toEqual([0, 3]);
    watch.destroy();
  });

  it('honours a custom equal when it settles a batch on the original value', () => {
    const value = craftSignal({ id: 1 }, { equal: (a, b) => a.id === b.id });
    const run = vi.fn();
    const watch = craftWatch(() => run(value()));
    run.mockClear();
    craftBatch(() => {
      value.set({ id: 2 });
      value.set({ id: 1 });
    });
    expect(run).not.toHaveBeenCalled();
    watch.destroy();
  });
});

describe('batches published by renderer effects', () => {
  it('drains a wide component fanout without recursively flushing the queue', () => {
    const source = craftSignal(0);
    const cells = Array.from({ length: 6000 }, () => craftSignal(0));
    const watchers = cells.map((cell) =>
      craftWatch(() => {
        const value = source();
        craftBatch(() => cell.set(value));
      }),
    );
    try {
      expect(() => source.set(1)).not.toThrow();
      expect(cells.every((cell) => cell() === 1)).toBe(true);
      source.set(2);
      expect(cells.every((cell) => cell() === 2)).toBe(true);
    } finally {
      watchers.forEach((watch) => watch.destroy());
    }
  });
});

describe('failed reentrant publication', () => {
  it('balances deferred batches when an effect throws and the next update still drains', () => {
    const source = craftSignal(0);
    const cells = Array.from({ length: 20 }, () => craftSignal(0));
    const watchers = cells.map((cell, index) =>
      craftWatch(() => {
        const value = source();
        craftBatch(() => cell.set(value));
        if (value === 1 && index === 1)
          throw new Error('nested publication failed');
      }),
    );
    try {
      expect(() => source.set(1)).toThrow('nested publication failed');
      expect(() => source.set(2)).not.toThrow();
      expect(cells.every((cell) => cell() === 2)).toBe(true);
    } finally {
      watchers.forEach((watch) => watch.destroy());
    }
  });
});
