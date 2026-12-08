import { craftExpose, craftMethod, craftService, state } from '@craft-ts/core';

/** A global service: state, a method on that state and an exposed read. */
export const { Counter } = craftService(
  { name: 'counter', providedIn: 'global' },
  function* () {
    const count = yield* state('count', 0, function* ({ update }) {
      yield* craftMethod('increment', () => update((value) => value + 1));
    });
    yield* craftExpose('increment', count.increment);
    yield* craftExpose('doubled', function* () {
      return (yield* count()) * 2;
    });
  },
);
