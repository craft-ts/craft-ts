// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useSnippetHarness } from '../../../snippet-harness';

useSnippetHarness();

// #region example-6
import { craftService, on$, source$, state } from '@craft-ts/core';

const { Reset } = craftService(
  { name: 'Reset', providedIn: 'global' },
  function* () {
    // With an explicit value type, repeat the name as a type argument:
    // TypeScript cannot infer the one while you give the other.
    yield* source$<void, 'reset$'>('reset$');
  },
);

const { Counter } = craftService(
  { name: 'Counter', providedIn: 'global' },
  function* () {
    yield* state('counter', 0, function* ({ set }) {
      yield* on$(Reset, () => set(0));
    });

    yield* Reset.reset$();
  },
);
void Counter;
// #endregion example-6

describe('guide/reactivity/source.md #example-6', () => {
  it('loads the documented snippet', () => {
    expect(true).toBe(true);
  });
});
