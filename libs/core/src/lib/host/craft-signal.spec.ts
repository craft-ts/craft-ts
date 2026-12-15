import { describe, expect, it, vi } from 'vitest';
import {
  craftComputed,
  craftLinkedSignal,
  craftSignal,
  craftWatch,
  isCraftSignal,
  untracked,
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
