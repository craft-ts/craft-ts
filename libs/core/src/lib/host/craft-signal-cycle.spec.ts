import { describe, expect, it } from 'vitest';
import {
  craftBatch,
  craftLinkedSignal,
  craftSignal,
  craftWatch,
} from './craft-signal';

describe('reactive cycle', () => {
  // A cap above the guard's: without it the test would hang, not fail.
  const HARD_STOP = 500;

  it('stops the effect that writes what it reads, and only that one', () => {
    const value = craftSignal(0);
    let reads = 0;
    let writes = 0;
    const reader = craftWatch(() => {
      value();
      reads++;
      // An inner batch, as a renderer patching its children opens: its end is
      // held until this effect returns, which is what lets the two alternate.
      craftBatch(() => undefined);
    });
    const writer = craftWatch(() => {
      const current = value();
      if (++writes < HARD_STOP) value.set(current + 1);
    });

    expect(() => value.set(100)).toThrow(
      expect.objectContaining({ code: 'CRAFT_REACTIVE_CYCLE' }),
    );
    expect(writes).toBeLessThan(HARD_STOP);

    const before = reads;
    value.set(7);
    expect(reads).toBe(before + 1);
    reader.destroy();
    writer.destroy();
  });

  it('leaves a reader alone, however often its source is written', () => {
    const go = craftSignal(false);
    const value = craftSignal(0);
    let reads = 0;
    const reader = craftWatch(() => {
      value();
      reads++;
    });
    const writer = craftWatch(() => {
      if (!go()) return;
      for (let index = 1; index <= 1000; index++) value.set(index);
    });
    expect(() => go.set(true)).not.toThrow();
    expect(reads).toBe(1001);
    reader.destroy();
    writer.destroy();
  });

  it.each(['signal', 'linked'])(
    'counts each outer write to a %s on its own',
    (kind) => {
      const origin = craftSignal(0);
      const source =
        kind === 'signal'
          ? origin
          : craftLinkedSignal({ source: origin, computation: origin });
      const copy = craftSignal(0);
      const watch = craftWatch(() => copy.set(source()));
      expect(() => {
        for (let index = 1; index <= 1000; index++) source.set(index);
      }).not.toThrow();
      expect(copy()).toBe(1000);
      watch.destroy();
    },
  );
});
