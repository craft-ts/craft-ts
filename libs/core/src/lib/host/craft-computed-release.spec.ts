import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  craftComputed,
  craftLinkedSignal,
  craftSignal,
  craftWatch,
} from './craft-signal';

setFlagsFromString('--expose-gc');
const gc: () => void = runInNewContext('gc');

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function collected(ref: WeakRef<object>): Promise<boolean> {
  for (let attempt = 0; attempt < 20 && ref.deref(); attempt++) {
    await nextTurn();
    gc();
  }
  return !ref.deref();
}

describe('a computed read outside any effect', () => {
  // The weight is held by the computation, not by the handle.
  const abandoned = (make: (weight: object) => void) => {
    const weight = {};
    make(weight);
    return new WeakRef(weight);
  };

  it.each([
    [
      'computed',
      (source: () => number, weight: object): void =>
        void craftComputed((): number => (void weight, source()))(),
    ],
    [
      'chain of computeds',
      (source: () => number, weight: object): void => {
        const inner = craftComputed((): number => (void weight, source()));
        craftComputed((): number => inner() + 1)();
      },
    ],
    [
      'linked signal',
      (source: () => number, weight: object): void =>
        void craftLinkedSignal({
          source,
          computation: (): number => (void weight, source()),
        })(),
    ],
  ] as const)('is collected once abandoned: %s', async (_, make) => {
    const source = craftSignal(0);
    const first = abandoned((weight) => make(source, weight));
    // Flushes what the first call may have left on the stack.
    const second = abandoned((weight) => make(source, weight));

    expect(await collected(first)).toBe(true);
    expect(source()).toBe(0);
    void second;
  });

  it('keeps its cached value while its sources hold the same', async () => {
    const source = craftSignal(1);
    const compute = vi.fn(() => ({ doubled: source() * 2 }));
    const inner = craftComputed(compute);
    const outer = craftComputed(() => ({ of: inner() }));
    const first = outer();

    await nextTurn();
    craftSignal(0).set(1);

    expect(outer()).toBe(first);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('computes again after a source changed', async () => {
    const source = craftSignal(1);
    const inner = craftComputed(() => source() * 2);
    const outer = craftComputed(() => inner() + 1);
    expect(outer()).toBe(3);

    await nextTurn();
    source.set(2);

    expect(outer()).toBe(5);
    await nextTurn();
    expect(outer()).toBe(5);
  });

  it('wakes an effect that reads it after it was released', async () => {
    const source = craftSignal(1);
    const inner = craftComputed(() => source() * 2);
    const outer = craftComputed(() => inner() + 1);
    outer();
    await nextTurn();

    const seen: number[] = [];
    const watch = craftWatch(() => void seen.push(outer()));
    source.set(2);

    expect(seen).toEqual([3, 5]);
    watch.destroy();
  });

  it('keeps a local write of a linked signal', async () => {
    const source = craftSignal(1);
    const linked = craftLinkedSignal({
      source: () => source(),
      computation: () => source() * 2,
    });
    linked.set(7);
    expect(linked()).toBe(7);

    await nextTurn();
    expect(linked()).toBe(7);
    source.set(2);
    expect(linked()).toBe(4);
  });
});
