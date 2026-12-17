import { afterEach, describe, expect, it } from 'vitest';
import {
  craftMethod,
  craftStateMachine,
  craftUse,
  CraftInjector,
  initStateMachine,
  on$,
  runInCraftContext,
  state,
  transitionStep,
} from '@craft-ts/core';
import {
  ɵcraftBatch as craftBatch,
  ɵcreateCraftChildInjector as createCraftChildInjector,
} from '@craft-ts/core/internal';
import { CraftTestBed as TestBed } from '@craft-ts/core/testing';
import { filter, toChanges, type CraftStream } from '../index';

function owner() {
  return createCraftChildInjector([], TestBed.inject(CraftInjector));
}

function values<A>(stream: CraftStream<A, unknown>) {
  const seen: A[] = [];
  const subscription = stream.subscribe({ next: (value) => seen.push(value) });
  return { seen, subscription };
}

function cell<T>(initial: T) {
  return craftUse(
    state('cell', initial, function* ({ set }) {
      yield* craftMethod('setTo', (value: T) =>
        set(value as Parameters<typeof set>[0]),
      );
    }),
  );
}

describe('toChanges(reader)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('does not emit the value held at subscription: it is not a change', () => {
    runInCraftContext(owner(), () => {
      const count = cell(0);
      const { seen } = values(toChanges(count));
      expect(seen).toEqual([]);

      craftUse(count.setTo(1));
      craftUse(count.setTo(2));
      expect(seen).toEqual([1, 2]);
    });
  });

  it('does not emit an undefined start, nor skip a change to undefined, 0, "" or false', () => {
    runInCraftContext(owner(), () => {
      const started = cell<number | undefined>(undefined);
      const fromUndefined = values(toChanges(started));
      craftUse(started.setTo(3));
      craftUse(started.setTo(0));
      craftUse(started.setTo(undefined));
      expect(fromUndefined.seen).toEqual([3, 0, undefined]);

      const text = cell('a');
      const texts = values(toChanges(text));
      craftUse(text.setTo(''));
      expect(texts.seen).toEqual(['']);

      const flag = cell(true);
      const flags = values(toChanges(flag));
      craftUse(flag.setTo(false));
      expect(flags.seen).toEqual([false]);
    });
  });

  it('does not emit when the state is set to the value it already holds', () => {
    runInCraftContext(owner(), () => {
      const count = cell(0);
      const { seen } = values(toChanges(count));

      craftUse(count.setTo(0));
      craftUse(count.setTo(1));
      craftUse(count.setTo(1));
      expect(seen).toEqual([1]);
    });
  });

  it('emits once, with the last value, for several writes in one batch', () => {
    runInCraftContext(owner(), () => {
      const count = cell(0);
      const { seen } = values(toChanges(count));

      craftBatch(() => {
        craftUse(count.setTo(1));
        craftUse(count.setTo(2));
        craftUse(count.setTo(3));
      });
      expect(seen).toEqual([3]);
    });
  });

  it('emits nothing for a batch that ends on the value it started with', () => {
    runInCraftContext(owner(), () => {
      const count = cell(0);
      const { seen } = values(toChanges(count));

      craftBatch(() => {
        craftUse(count.setTo(1));
        craftUse(count.setTo(0));
      });
      expect(seen).toEqual([]);
    });
  });

  it('is cold: a later subscription starts from the value of its own start', () => {
    runInCraftContext(owner(), () => {
      const count = cell(0);
      const stream = toChanges(count);
      const first = values(stream);
      craftUse(count.setTo(4));
      const second = values(stream);
      craftUse(count.setTo(5));

      expect(first.seen).toEqual([4, 5]);
      expect(second.seen).toEqual([5]);
    });
  });

  it('runs its consumer untracked: what the consumer reads is not a trigger', () => {
    runInCraftContext(owner(), () => {
      const count = cell(0);
      const other = cell('a');
      const calls: string[] = [];
      toChanges(count).subscribe({
        next: (value) => calls.push(`${value}${craftUse(other())}`),
      });

      craftUse(count.setTo(1));
      craftUse(other.setTo('b'));
      expect(calls).toEqual(['1a']);
    });
  });

  it('stops emitting once the subscription is closed', () => {
    runInCraftContext(owner(), () => {
      const count = cell(0);
      const { seen, subscription } = values(toChanges(count));

      craftUse(count.setTo(1));
      subscription.unsubscribe();
      craftUse(count.setTo(2));
      expect(seen).toEqual([1]);
    });
  });

  it('is released with its host when consumed through on$', () => {
    const injector = owner();
    const seen: number[] = [];
    const count = runInCraftContext(injector, () => {
      const count = cell(0);
      craftUse(
        state('mirror', 0, function* () {
          yield* on$(toChanges(count), (value) => {
            seen.push(value);
          });
        }),
      );
      return count;
    });

    runInCraftContext(injector, () => craftUse(count.setTo(7)));
    injector.destroy();
    runInCraftContext(owner(), () => craftUse(count.setTo(9)));
    expect(seen).toEqual([7]);
  });

  // A step registers its reactions when the machine is created, and each runs
  // with its declaring step restored: `transit()` inside one targets that
  // step, whatever the machine is on when the value changes.
  it('moves a state machine to the step that registered the reaction', () => {
    type Status = 'idle' | 'loading' | 'resolved';
    runInCraftContext(owner(), () => {
      const machine = craftUse(
        craftStateMachine(
          'saving',
          function* () {
            const status = yield* state(
              'status',
              'idle' as Status,
              function* ({ set }) {
                yield* craftMethod('to', (next: Status) => set(next));
              },
            );
            return { status };
          },
          function* ({ status }, transit) {
            return {
              reading: transitionStep(function* () {
                yield* initStateMachine(() => transit());
                yield* on$(
                  toChanges(status).pipe(filter((next) => next === 'resolved')),
                  () => transit(),
                );
              }),
              saving: transitionStep(function* () {
                yield* on$(
                  toChanges(status).pipe(filter((next) => next === 'loading')),
                  () => transit(),
                );
              }),
            };
          },
          function* () {
            return {};
          },
        ),
      );

      expect(craftUse(machine.currentStep())).toBe('reading');
      craftUse(machine.context.status.to('loading'));
      expect(craftUse(machine.currentStep())).toBe('saving');
      craftUse(machine.context.status.to('resolved'));
      expect(craftUse(machine.currentStep())).toBe('reading');
    });
  });
});
