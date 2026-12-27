import { describe, expectTypeOf, it } from 'vitest';
import { craftAwait } from './craft-await';
import { craftGen } from './craft-gen';
import { craftMethod } from './craft-method';
import { craftSleep } from './temporal-runtime';

// Type-only: nothing here runs. A craftMethod body is driven synchronously.
const refused = () => {
  // @ts-expect-error craftAwait needs the async driver: use craftGen
  craftMethod('send', function* () {
    return yield* craftAwait(Promise.resolve('ok'));
  });
  // @ts-expect-error craftSleep needs the async driver: use craftGen
  craftMethod('later', function* () {
    yield* craftSleep(10);
  });
  const helper = craftGen(function* () {
    return yield* craftAwait(Promise.resolve(1));
  });
  // @ts-expect-error the wait is refused through a helper too
  craftMethod('helped', function* () {
    return yield* helper();
  });
};

const accepted = () => {
  craftMethod('now', function* () {
    return 'ok';
  });
  craftGen(function* () {
    yield* craftSleep(10);
    return yield* craftAwait(Promise.resolve('ok'));
  });
};

describe('a craftMethod that awaits', () => {
  it('is refused by the compiler', () => {
    expectTypeOf(refused).toBeFunction();
    expectTypeOf(accepted).toBeFunction();
  });
});
