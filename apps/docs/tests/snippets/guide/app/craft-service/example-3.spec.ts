// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region example-3
import { craftService, state, craftMethod } from '@craft-ts/core';

const { Counter } = craftService(
  { name: 'Counter', providedIn: 'global' },
  function* () {
    yield* state('counter', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
      yield* craftMethod('decrement', () => update((value) => value - 1));
    });
  },
);

const { CounterConsumer } = craftService(
  { name: 'CounterConsumer', providedIn: 'global' },
  function* () {
    yield* Counter.counter.increment();
    // Yield just the member the consumer needs; it stays under `counter`.
    yield* Counter.counter();
  },
);
void CounterConsumer;
// #endregion example-3

describe('guide/app/craft-service.md #example-3', () => {
  it('loads the documented snippet', () => {
    expect(true).toBe(true);
  });
});
