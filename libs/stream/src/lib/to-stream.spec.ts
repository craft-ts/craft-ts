import { afterEach, describe, expect, it } from 'vitest';
import {
  craftComputed,
  craftMethod,
  craftSignal,
  craftUse,
  CraftInjector,
  deepYieldable,
  on$,
  runInCraftContext,
  state,
} from '@craft-ts/core';
import {
  ɵcraftBatch as craftBatch,
  ɵcreateCraftChildInjector as createCraftChildInjector,
} from '@craft-ts/core/internal';
import { CraftTestBed as TestBed } from '@craft-ts/core/testing';
import { take, toChanges, toStream, type CraftStream } from '../index';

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

  for (const [name, stream, opening] of [
    ['toStream', toStream, [0]],
    ['toChanges', toChanges, []],
  ] as const) {
    it(`${name} delivers a value its own listener wrote, after the listener returns`, () => {
      runInCraftContext(owner(), () => {
        const count = counter();
        const seen: string[] = [];
        stream(count).subscribe({
          next: (value) => {
            seen.push(`in ${value}`);
            if (value === 1) craftUse(count.setTo(2));
            seen.push(`out ${value}`);
          },
        });

        craftUse(count.setTo(1));
        craftUse(count.setTo(9));
        expect(seen).toEqual(
          [...opening, 1, 2, 9].flatMap((value) => [
            `in ${value}`,
            `out ${value}`,
          ]),
        );
      });
    });
  }

  it('delivers a value written by the listener of the value held at subscription', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const seen: number[] = [];
      toStream(count).subscribe({
        next: (value) => {
          seen.push(value);
          if (value < 3) craftUse(count.setTo(value + 1));
        },
      });
      expect(seen).toEqual([0, 1, 2, 3]);
    });
  });

  it('refuses a listener that writes a new value at every delivery', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const seen: number[] = [];
      toChanges(count).subscribe({
        next: (value) => {
          seen.push(value);
          craftUse(count.setTo(value + 1));
        },
      });

      expect(() => craftUse(count.setTo(1))).toThrow(
        'Reactive cycle: toChanges',
      );
      expect(seen).toHaveLength(100);
    });
  });
});

describe.each([
  ['toStream', toStream, 2],
  ['toChanges', toChanges, 1],
] as const)('%s on every form of source', (_name, create, expected) => {
  afterEach(() => TestBed.resetTestingModule());

  function sources() {
    const user = craftUse(
      state('user', { n: 0, tags: { a: 0 } }, function* ({ set }) {
        yield* craftMethod('put', (n: number) => set({ n, tags: { a: n } }));
      }),
    );
    const derived = craftUse(
      craftComputed('derived', function* () {
        return { q: { r: (yield* user()).n } };
      }),
    );
    return { user, derived };
  }

  function deliveries(
    pick: (made: ReturnType<typeof sources>) => Parameters<typeof toStream>[0],
  ) {
    return runInCraftContext(owner(), () => {
      const made = sources();
      let count = 0;
      const errors: unknown[] = [];
      create(pick(made)).subscribe({
        next: () => count++,
        error: (error) => errors.push(error),
      });
      craftUse(made.user.put(1));
      return { count, errors };
    });
  }

  it.each<[string, Parameters<typeof deliveries>[0]]>([
    ['state', ({ user }) => user],
    ['deep root', ({ user }) => deepYieldable(user)],
    ['computed object', ({ derived }) => derived],
  ])('delivers one value per write: %s', (_form, pick) => {
    expect(deliveries(pick)).toEqual({ count: expected, errors: [] });
  });

  // A deep reader is a generator function: reading it tracks nothing and hands
  // out a new object each time, so it only ever delivers at subscription.
  it.each<[string, Parameters<typeof deliveries>[0]]>([
    ['deep leaf', ({ user }) => deepYieldable(user).n],
    ['deep object', ({ user }) => deepYieldable(user).tags],
    ['deep computed', ({ derived }) => deepYieldable(derived).q],
  ])('does not take a new object for a write: %s', (_form, pick) => {
    expect(deliveries(pick)).toEqual({ count: expected - 1, errors: [] });
  });

  it('delivers an object mutated in place and published by its signal', () => {
    runInCraftContext(owner(), () => {
      const held = { n: 0 };
      const source = craftSignal(held, { equal: () => false });
      const seen: number[] = [];
      create(source).subscribe({ next: (value) => seen.push(value.n) });

      held.n = 1;
      source.set(held);
      expect(seen).toHaveLength(expected);
      expect(seen.at(-1)).toBe(1);
    });
  });
});

describe('toStream(reader) closed while a value is delivered', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('delivers nothing more to a listener which writes, then unsubscribes', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const seen: number[] = [];
      const subscription = toChanges(count).subscribe({
        next: (value) => {
          seen.push(value);
          craftUse(count.setTo(value + 1));
          subscription.unsubscribe();
        },
      });

      craftUse(count.setTo(1));
      expect(seen).toEqual([1]);
    });
  });

  it('stops after take(1), even with a listener which writes', () => {
    runInCraftContext(owner(), () => {
      const count = counter();
      const seen: number[] = [];
      const errors: unknown[] = [];
      toStream(count)
        .pipe(take(1))
        .subscribe({
          next: (value) => {
            seen.push(value);
            craftUse(count.setTo(value + 1));
          },
          error: (error) => errors.push(error),
        });

      craftUse(count.setTo(5));
      expect(seen).toEqual([0]);
      expect(errors).toEqual([]);
    });
  });

  it('delivers nothing more once the listener destroyed the owner', () => {
    const injector = owner();
    const seen: number[] = [];
    const count = runInCraftContext(injector, () => {
      const count = counter();
      craftUse(
        state('mirror', 0, function* () {
          yield* on$(toChanges(count), (value) => {
            seen.push(value);
            craftUse(count.setTo(value + 1));
            injector.destroy();
          });
        }),
      );
      return count;
    });

    runInCraftContext(injector, () => craftUse(count.setTo(1)));
    expect(seen).toEqual([1]);
  });
});
