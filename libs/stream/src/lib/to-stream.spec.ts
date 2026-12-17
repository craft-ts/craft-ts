import { afterEach, describe, expect, it } from 'vitest';
import {
  craftMethod,
  craftUse,
  CraftInjector,
  on$,
  runInCraftContext,
  state,
} from '@craft-ts/core';
import {
  ɵcraftBatch as craftBatch,
  ɵcreateCraftChildInjector as createCraftChildInjector,
} from '@craft-ts/core/internal';
import { CraftTestBed as TestBed } from '@craft-ts/core/testing';
import { toStream, type CraftStream } from '../index';

function owner() {
  return createCraftChildInjector([], TestBed.inject(CraftInjector));
}

function values<A>(stream: CraftStream<A, unknown>) {
  const seen: A[] = [];
  const subscription = stream.subscribe({ next: (value) => seen.push(value) });
  return { seen, subscription };
}

function counter() {
  return craftUse(
    state('count', 0, function* ({ set }) {
      yield* craftMethod('setTo', (value: number) => set(value));
    }),
  );
}

describe('toStream(reader)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('emits the current value on subscription, then each change', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const { seen } = values(toStream(count));

      expect(seen).toEqual([0]);
      craftUse(count.setTo(1));
      craftUse(count.setTo(2));
      expect(seen).toEqual([0, 1, 2]);
    });
  });

  it('does not emit when the state is set to the value it already holds', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const { seen } = values(toStream(count));

      craftUse(count.setTo(0));
      craftUse(count.setTo(1));
      craftUse(count.setTo(1));
      expect(seen).toEqual([0, 1]);
    });
  });

  it('emits once, with the last value, for several writes in one batch', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const { seen } = values(toStream(count));

      craftBatch(() => {
        craftUse(count.setTo(1));
        craftUse(count.setTo(2));
        craftUse(count.setTo(3));
      });
      expect(seen).toEqual([0, 3]);
    });
  });

  it('emits nothing for a batch that ends on the value it started with', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const { seen } = values(toStream(count));

      craftBatch(() => {
        craftUse(count.setTo(1));
        craftUse(count.setTo(0));
      });
      expect(seen).toEqual([0]);
    });
  });

  it('is cold: each subscription starts its own watch and sees the current value', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const stream = toStream(count);
      const first = values(stream);
      craftUse(count.setTo(4));
      const second = values(stream);
      craftUse(count.setTo(5));

      expect(first.seen).toEqual([0, 4, 5]);
      expect(second.seen).toEqual([4, 5]);
    });
  });

  it('stops emitting once the subscription is closed', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const { seen, subscription } = values(toStream(count));

      craftUse(count.setTo(1));
      subscription.unsubscribe();
      craftUse(count.setTo(2));
      expect(seen).toEqual([0, 1]);
    });
  });

  it('is released with its host when consumed through on$', () => {
    const injector = owner();
    const seen: number[] = [];
    const count = runInCraftContext(injector, () => {
      const count = counter();
      craftUse(
        state('mirror', 0, function* () {
          yield* on$(toStream(count), (value) => {
            seen.push(value);
          });
        }),
      );
      return count;
    });

    runInCraftContext(injector, () => craftUse(count.setTo(7)));
    injector.destroy();
    runInCraftContext(owner(), () => craftUse(count.setTo(9)));
    expect(seen).toEqual([0, 7]);
  });
});
