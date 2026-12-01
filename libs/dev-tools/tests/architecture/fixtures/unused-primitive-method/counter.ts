import { craftMethod, craftService, state } from '../craft-runtime';

export const { Counter } = craftService(
  { name: 'Counter', providedIn: 'global' },
  function* () {
    yield* state(
      'counter',
      0,
      function* ({ update }) {
        yield* craftMethod('increment', () => update((value) => value + 1));
        yield* craftMethod('unused', () => update((value) => value - 1));
      },
    );
  },
);
