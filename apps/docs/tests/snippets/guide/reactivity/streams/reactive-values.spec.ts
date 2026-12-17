// @vitest-environment jsdom
import { craftUse } from '@craft-ts/core';
import { setupCraftServiceTestingByRegister } from '@craft-ts/core/testing';
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region reactive-values
import { craftMethod, craftService, on$, state } from '@craft-ts/core';
import { toChanges, toStream } from '@craft-ts/stream';

const { Counter } = craftService(
  { name: 'Counter', providedIn: 'global' },
  function* () {
    const count = yield* state('count', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((n) => n + 1));
    });

    // Starts at 0: the 0 `count` holds when the listener starts is not an event.
    yield* state('changes', 0, function* ({ update }) {
      yield* on$(toChanges(count), () => update((n) => n + 1));
    });

    // Starts at 1: `toStream` also delivers the value `count` holds now.
    yield* state('seen', 0, function* ({ update }) {
      yield* on$(toStream(count), () => update((n) => n + 1));
    });
  },
);
// #endregion reactive-values

describe('guide/reactivity/streams.md #reactive-values', () => {
  it('counts the changes, and the value held at the start only for toStream', async () => {
    const { sut } = await setupCraftServiceTestingByRegister(Counter, {
      Counter: 'real',
    });

    expect(craftUse(sut.changes())).toBe(0);
    expect(craftUse(sut.seen())).toBe(1);

    craftUse(sut.count.increment());
    craftUse(sut.count.increment());

    expect(craftUse(sut.changes())).toBe(2);
    expect(craftUse(sut.seen())).toBe(3);
  });
});
