import { describe, expect, it, vi } from 'vitest';
import {
  craftBatch,
  craftComputed,
  craftLinkedSignal,
  craftSignal,
  craftWatch,
  isCraftSignal,
  untracked,
  ɵcraftDetachedEffect,
  ɵcraftRunAgainIfReached,
  ɵcraftRunWasReached,
  ɵcraftWatchValue,
} from './craft-signal';
import { RAW_REACTIVE_VALUE } from '../reactive-read';

describe('craftSignal', () => {
  it('notifies a computed when the source updates', () => {
    const count = craftSignal(0);
    const doubled = craftComputed(() => count() * 2);
    expect(doubled()).toBe(0);
    count.set(2);
    expect(doubled()).toBe(4);
    expect(isCraftSignal(doubled)).toBe(true);
  });

  it('untracked does not subscribe', () => {
    const count = craftSignal(0);
    const seen = craftComputed(() => untracked(() => count()));
    expect(seen()).toBe(0);
    count.set(1);
    expect(seen()).toBe(0);
  });

  it('retains the raw reactive value for Craft internals', () => {
    const count = craftSignal(0);

    expect(
      Object.getOwnPropertyDescriptor(count, RAW_REACTIVE_VALUE)?.value,
    ).toBe(count);
  });

  it('links a writable signal to its source', () => {
    const count = craftSignal(1);
    const doubled = craftLinkedSignal({
      source: count,
      computation: () => count() * 2,
    });

    expect(doubled()).toBe(2);
    doubled.set(9);
    expect(doubled()).toBe(9);
    count.set(3);
    expect(doubled()).toBe(6);
  });

  it('does not keep recomputing an unread linked signal', () => {
    const count = craftSignal(1);
    const computation = vi.fn(() => count() * 2);
    const doubled = craftLinkedSignal({
      source: count,
      computation,
    });

    expect(doubled()).toBe(2);
    computation.mockClear();

    count.set(2);
    expect(computation).not.toHaveBeenCalled();
    expect(doubled()).toBe(4);
  });

  it('keeps a local write made before the first linked read', () => {
    const count = craftSignal(1);
    const doubled = craftLinkedSignal({
      source: count,
      computation: () => count() * 2,
    });

    doubled.set(9);

    expect(doubled()).toBe(9);
  });

  it('watches dependencies until destroyed', () => {
    const count = craftSignal(0);
    const seen: number[] = [];
    const cleaned: number[] = [];
    const watch = craftWatch(() => {
      const value = count();
      seen.push(value);
      return () => cleaned.push(value);
    });

    count.set(1);
    expect(seen).toEqual([0, 1]);
    expect(cleaned).toEqual([0]);

    watch.destroy();
    count.set(2);
    expect(seen).toEqual([0, 1]);
    expect(cleaned).toEqual([0, 1]);
  });

  it('accepts the Task 2 effect option shape', () => {
    const watch = craftWatch(
      () => {
        /* noop */
      },
      {
        injector: {} as never,
        manualCleanup: true,
        debugName: 'compatible-watch',
      },
    );

    watch.destroy();
  });
});

describe('craftWatch failure isolation', () => {
  it('lets the other watchers run when one throws, re-raises at the write, and reruns the failing one', () => {
    const source = craftSignal(0);
    const other = vi.fn();
    const failing = vi.fn((value: number) => {
      if (value === 1) throw new Error('watcher');
    });
    const first = craftWatch(() => failing(source()));
    const second = craftWatch(() => other(source()));

    expect(() => source.set(1)).toThrow('watcher');
    expect(other).toHaveBeenLastCalledWith(1);

    source.set(2);
    expect(failing).toHaveBeenLastCalledWith(2);
    expect(other).toHaveBeenLastCalledWith(2);
    first.destroy();
    second.destroy();
  });

  it('isolates the effects of the renderer the same way', () => {
    const source = craftSignal(0);
    const seen: string[] = [];
    const stops = ['a', 'b', 'c'].map((id) =>
      ɵcraftDetachedEffect(() => {
        const value = source();
        if (value === 1 && id !== 'c') throw new Error(`failed ${id}`);
        seen.push(`${id}${value}`);
      }),
    );
    seen.length = 0;

    expect(() => source.set(1)).toThrow(AggregateError);
    expect(seen).toEqual(['c1']);

    source.set(2);
    expect(seen).toEqual(['c1', 'a2', 'b2', 'c2']);
    stops.forEach((stop) => stop());
  });

  it('raises the failure of an effect woken from another one at the outer write', () => {
    const source = craftSignal(0);
    const relayed = craftSignal(0);
    const after = vi.fn();
    const stops = [
      ɵcraftDetachedEffect(() => {
        relayed.set(source());
        after(source());
      }),
      ɵcraftDetachedEffect(() => {
        if (relayed() === 1) throw new Error('woken');
      }),
    ];

    expect(() => source.set(1)).toThrow('woken');
    expect(after).toHaveBeenLastCalledWith(1);
    stops.forEach((stop) => stop());
  });

  it('aggregates several failures of one publication', () => {
    const source = craftSignal(0);
    const watches = [1, 2].map((id) =>
      craftWatch(() => {
        if (source() === 1) throw new Error(`failed ${id}`);
      }),
    );
    expect(() => source.set(1)).toThrow(AggregateError);
    watches.forEach((watch) => watch.destroy());
  });

  it('drops a watcher whose first run throws: it keeps no subscription', () => {
    const source = craftSignal(0);
    const run = vi.fn(() => {
      throw new Error('first');
    });
    expect(() =>
      craftWatch(() => {
        source();
        run();
      }),
    ).toThrow('first');
    run.mockClear();
    source.set(1);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('a batch ended inside a running effect', () => {
  it('lets the effects queued behind it run after it, so none of their writes is lost to it', () => {
    const trigger = craftSignal(0);
    const page = craftSignal('home');
    const other = craftSignal(0);
    const seen: string[] = [];
    // The first subscriber of `trigger` reads the page, then ends a batch of
    // its own (a renderer patching a child's inputs does exactly that).
    craftWatch(() => {
      trigger();
      seen.push(page());
      craftBatch(() => other.set(untracked(() => other()) + 1));
    });
    // The second one, queued behind it by the same write, moves the page.
    craftWatch(() => {
      if (trigger() === 1) page.set('admin');
    });
    seen.length = 0;

    trigger.set(1);

    // The first one reads the page again: it saw it move, not only the old value.
    expect(seen.at(-1)).toBe('admin');
  });

  it('drains its queue after the effect returns, not before the batch does', () => {
    const trigger = craftSignal(0);
    const other = craftSignal(0);
    const order: string[] = [];
    craftWatch(() => {
      if (trigger() === 0) return;
      order.push('first starts');
      craftBatch(() => other.set(1));
      order.push('first returns');
    });
    craftWatch(() => {
      if (other() === 1) order.push('second runs');
    });

    trigger.set(1);

    expect(order).toEqual(['first starts', 'first returns', 'second runs']);
  });

  it('still drains at the end of a batch ended outside any effect', () => {
    const value = craftSignal(0);
    const seen: number[] = [];
    craftWatch(() => {
      seen.push(value());
    });

    craftBatch(() => value.set(1));

    expect(seen).toEqual([0, 1]);
  });

  it('drains the batches of a first run at once, as a component rendering reads what it wrote', () => {
    const value = craftSignal(0);
    const seen: number[] = [];
    craftWatch(() => {
      craftBatch(() => value.set(1));
      seen.push(untracked(() => value()));
    });
    expect(seen).toEqual([1]);
  });
});

describe('a cleanup that throws', () => {
  it('does not make the neighbouring watchers miss the update', () => {
    const value = craftSignal(0);
    const failing: number[] = [];
    const neighbour: number[] = [];
    const first = craftWatch(() => {
      const current = value();
      failing.push(current);
      return () => {
        if (current === 0) throw new Error('cleanup');
      };
    });
    const second = craftWatch(() => void neighbour.push(value()));

    expect(() => value.set(1)).toThrow('cleanup');
    expect(neighbour).toEqual([0, 1]);

    value.set(2);
    expect(failing).toEqual([0, 1, 2]);
    expect(neighbour).toEqual([0, 1, 2]);
    first.destroy();
    second.destroy();
  });

  it('reaches the caller of destroy()', () => {
    const watch = craftWatch(() => () => {
      throw new Error('cleanup');
    });

    expect(() => watch.destroy()).toThrow('cleanup');
  });

  it('is raised once the batch is published', () => {
    const value = craftSignal(0);
    const neighbour: number[] = [];
    const first = craftWatch(() => {
      value();
      return () => {
        throw new Error('cleanup');
      };
    });
    const second = craftWatch(() => void neighbour.push(value()));

    expect(() => craftBatch(() => value.set(1))).toThrow('cleanup');
    expect(neighbour).toEqual([0, 1]);
    expect(() => first.destroy()).toThrow('cleanup');
    second.destroy();
  });
});

describe('a watcher destroyed during its own run', () => {
  it('runs the cleanup of that run once, after its body', () => {
    const source = craftSignal(0);
    const relay = craftSignal(0);
    const log: string[] = [];
    const watch = craftWatch(() => {
      const current = source();
      log.push(`run ${current}`);
      relay.set(current);
      log.push(`end ${current}`);
      return () => log.push(`cleanup ${current}`);
    });
    const destroyer = craftWatch(() => {
      if (relay() === 1) watch.destroy();
    });

    source.set(1);
    expect(log).toEqual([
      'run 0',
      'end 0',
      'cleanup 0',
      'run 1',
      'end 1',
      'cleanup 1',
    ]);

    source.set(2);
    watch.destroy();
    expect(log).toHaveLength(6);
    destroyer.destroy();
  });

  it('raises the failure of that cleanup at the write, after the neighbours ran', () => {
    const source = craftSignal(0);
    const neighbour: number[] = [];
    const watch = craftWatch(() => {
      const current = source();
      if (current === 1) watch.destroy();
      return () => {
        if (current === 1) throw new Error('cleanup');
      };
    });
    const second = craftWatch(() => void neighbour.push(source()));

    expect(() => source.set(1)).toThrow('cleanup');
    expect(neighbour).toEqual([0, 1]);
    expect(() => source.set(2)).not.toThrow();
    expect(neighbour).toEqual([0, 1, 2]);
    second.destroy();
  });
});

describe('a watcher reached by a write while it runs', () => {
  it('is told once a value it has read is written', () => {
    const source = craftSignal(0);
    const reached: boolean[] = [];
    const watch = craftWatch(() => {
      source();
      reached.push(ɵcraftRunWasReached());
      source.set(1);
      reached.push(ɵcraftRunWasReached());
    });

    // The kernel does not run it again for its own write.
    expect(reached).toEqual([false, true]);
    watch.destroy();
  });

  it('is told through a computed too', () => {
    const source = craftSignal(0);
    const doubled = craftComputed(() => source() * 2);
    let reached = false;
    const watch = craftWatch(() => {
      doubled();
      source.set(1);
      reached = ɵcraftRunWasReached();
    });

    expect(reached).toBe(true);
    watch.destroy();
  });

  it('is not told for a value written before it is read', () => {
    const source = craftSignal(0);
    let reached = true;
    const watch = craftWatch(() => {
      source.set(1);
      source();
      reached = ɵcraftRunWasReached();
    });

    expect(reached).toBe(false);
    watch.destroy();
  });

  it('starts each run untold', () => {
    const source = craftSignal(0);
    const again = craftSignal(0);
    const atStart: boolean[] = [];
    const watch = craftWatch(() => {
      atStart.push(ɵcraftRunWasReached());
      again();
      if (source() === 0) source.set(1);
    });

    again.set(1);

    expect(atStart).toEqual([false, false]);
    watch.destroy();
  });

  it('is false outside an effect', () => {
    expect(ɵcraftRunWasReached()).toBe(false);
  });
});

describe('ɵcraftWatchValue', () => {
  it('does not take the new object of an unmemoised reader for a write', () => {
    const source = craftSignal(0);
    const seen: number[] = [];
    const watch = ɵcraftWatchValue(
      () => ({ n: source() }),
      (value) => seen.push(value.n),
      { name: 'unmemoised' },
    );

    source.set(1);
    watch.destroy();

    expect(seen).toEqual([0, 1]);
  });
});

describe('ɵcraftRunAgainIfReached', () => {
  /** An effect that writes, up to `to`, what it has just read. */
  function climbing(to = 3, asks = true) {
    const value = craftSignal(0);
    const seen: number[] = [];
    const run = () => {
      if (asks) ɵcraftRunAgainIfReached();
      seen.push(value());
      if (value() < to) value.set(value() + 1);
    };
    return { value, seen, run };
  }
  const writeElsewhere = () => craftSignal(0).set(1);

  it('runs again after a write of what the run has read', () => {
    const { seen, run } = climbing();
    const stop = ɵcraftDetachedEffect(run);

    expect(seen).toEqual([0, 1, 2, 3]);
    stop();
  });

  it('leaves alone an effect that does not ask', () => {
    const { value, seen, run } = climbing(3, false);
    const stop = ɵcraftDetachedEffect(run);

    expect([seen, value()]).toEqual([[0], 1]);
    stop();
  });

  it('runs again once a batch is over', () => {
    const { seen, run } = climbing();
    let inside: number[] = [];
    craftBatch(() => {
      ɵcraftDetachedEffect(run);
      inside = [...seen];
    });

    expect([inside, seen]).toEqual([[0], [0, 1, 2, 3]]);
  });

  it('runs again when created inside another effect', () => {
    const { seen, run } = climbing();
    ɵcraftDetachedEffect(() => {
      ɵcraftDetachedEffect(run);
    });

    expect(seen).toEqual([0, 1, 2, 3]);
  });

  it('does not run again once stopped', () => {
    const { value, seen, run } = climbing();
    const go = craftSignal(false);
    const stop: () => void = ɵcraftDetachedEffect(() => {
      if (!go()) return ɵcraftRunAgainIfReached();
      run();
      stop();
    });

    go.set(true);
    value.set(10);

    expect(seen).toEqual([0]);
  });

  it('gives the failure of a first run to its creator, and forgets it', () => {
    const { seen, run } = climbing();

    expect(() =>
      ɵcraftDetachedEffect(() => {
        run();
        throw new Error('boom');
      }),
    ).toThrow('boom');
    writeElsewhere();

    expect(seen).toEqual([0]);
  });

  it('raises once the failure of the run it asked for', () => {
    const value = craftSignal(0);
    const go = craftSignal(false);
    let runs = 0;
    const stop = ɵcraftDetachedEffect(() => {
      ɵcraftRunAgainIfReached();
      runs++;
      if (!go()) return;
      if (value() === 0) value.set(1);
      else throw new Error('boom');
    });

    expect(() => go.set(true)).toThrow('boom');
    expect(runs).toBe(3);

    expect(writeElsewhere).not.toThrow();
    expect(writeElsewhere).not.toThrow();
    expect(runs).toBe(3);
    stop();
  });

  it('runs again in the publication where another effect fails', () => {
    const go = craftSignal(false);
    const { value, seen, run } = climbing(2);
    ɵcraftDetachedEffect(() => {
      if (go()) throw new Error('boom');
    });
    ɵcraftDetachedEffect(() => {
      ɵcraftRunAgainIfReached();
      if (go()) run();
    });

    expect(() => go.set(true)).toThrow('boom');

    expect([seen, value()]).toEqual([[0, 1, 2], 2]);
  });

  it('keeps the effect it creates when the run it asked for makes another one fail', () => {
    const poison = craftSignal(false);
    const value = craftSignal(0);
    let runs = 0;
    ɵcraftDetachedEffect(() => {
      if (poison()) throw new Error('boom');
    });

    expect(() =>
      ɵcraftDetachedEffect(() => {
        ɵcraftRunAgainIfReached();
        runs++;
        if (value() === 0) value.set(1);
        else if (value() === 1) poison.set(true);
      }),
    ).toThrow('boom');
    value.set(5);

    expect(runs).toBe(3);
  });

  /** Writes for ever what it reads, while `on`. */
  function endless(on: () => boolean) {
    const value = craftSignal(0);
    let runs = 0;
    const run = () => {
      ɵcraftRunAgainIfReached();
      runs++;
      if (on()) value.set(value() + 1);
    };
    return { run, runs: () => runs };
  }

  it.each([
    ['at its creation', (create: () => void) => create()],
    ['after the batch it is created in', craftBatch],
  ])('stops a run that never ends %s', (_, wrap) => {
    const { run, runs } = endless(() => true);

    expect(() => wrap(() => void ɵcraftDetachedEffect(run))).toThrow(
      'Reactive cycle',
    );
    expect(runs()).toBe(101);
    expect(writeElsewhere).not.toThrow();
    expect(runs()).toBe(101);
  });

  it('stops a run that never ends at the write that starts it', () => {
    const go = craftSignal(false);
    const { run, runs } = endless(go);
    const stop = ɵcraftDetachedEffect(run);

    expect(() => go.set(true)).toThrow('Reactive cycle');
    expect(runs()).toBe(102);
    expect(writeElsewhere).not.toThrow();
    stop();
  });
});
