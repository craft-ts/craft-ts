import { describe, it } from 'vitest';
import { craftService, onAppStart } from './craft-service';
import { state } from './state';

describe('craftService options', () => {
  it('refuses `collection`, reserved for internal value services', () => {
    function* counter() {
      yield* state('count', 1);
    }

    craftService(
      // @ts-expect-error a craftService is one record, never a collection
      { name: 'Slot', providedIn: 'toProvide', collection: true },
      counter,
    );
    craftService(
      // @ts-expect-error a craftService is one record, never a collection
      { name: 'Slot', providedIn: 'global', collection: true },
      counter,
    );
    craftService(
      // @ts-expect-error a craftService is one record, never a collection
      { name: 'Slot', providedIn: 'global', appStart: true, collection: true },
      function* () {
        yield* counter();
        yield* onAppStart(() => undefined);
      },
    );
  });
});
