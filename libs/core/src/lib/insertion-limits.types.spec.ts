import { describe, expectTypeOf, it } from 'vitest';
import { craftSignal } from './host/craft-signal';
import { craftMethod } from './craft-method';
import { state } from './state';
import { insertForm } from './form/insert-form';
import { provideCraftFieldValueControl } from './form/craft-field.directive';
import type { CraftServiceProvider } from './craft-service/service-types';

// Type-only: nothing here runs.
const limits = () => {
  const two = state(
    'two',
    1,
    function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
    },
    function* ({ set }) {
      yield* craftMethod('reset', () => set(0));
    },
  );
  expectTypeOf(
    two,
  ).toEqualTypeOf<'ERROR: state(name, value, a, b) — compose the insertions with insertStatePipe(a, b)'>();

  const none = function* () {
    // Nothing to expose.
  };
  const nine = insertForm<string>(
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    none,
    none,
  );
  expectTypeOf(
    nine,
  ).toEqualTypeOf<'ERROR: insertForm takes 8 insertions at most — combine them with several yield* selectFormTree(context, …) in one insertion'>();

  return { two, nine };
};

const controls = () =>
  provideCraftFieldValueControl(() => ({ value: craftSignal('') }));

describe('insertion limits and the value control provider', () => {
  it('are checked by the compiler', () => {
    expectTypeOf(limits).toBeFunction();
    expectTypeOf(controls).returns.toMatchTypeOf<CraftServiceProvider>();
  });
});
