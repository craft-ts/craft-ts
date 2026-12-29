import {
  abstract,
  craftMethod,
  craftService,
  state,
  type ComponentDepsOf,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { craftComponent } from './component';
import { button } from './hyperscript';

// Calling a method of a state must not hide what the same handler reads beside
// it: one unknown request would absorb every other.

const { OpenProduct } = craftService(
  { name: 'OpenProduct', providedIn: 'abstract' },
  abstract<(productId: string) => string>(),
);
const { Picks } = craftService(
  { name: 'Picks', providedIn: 'global' },
  function* () {
    yield* state('picked', '', function* ({ set }) {
      yield* craftMethod('forget', () => set(''));
      yield* craftMethod('reset', function* () {
        yield* set('');
      });
    });
  },
);

type NeedsOf<Component> =
  ComponentDepsOf<Component> extends { readonly missingProvider: infer Missing }
    ? keyof Missing
    : never;

describe('a handler that calls a method of a state', () => {
  it('keeps the service read after a method that returns its result', () => {
    const _Page = craftComponent('ArrowMethod', function* () {
      const picks = yield* Picks();
      return button(
        {
          type: 'button',
          click: function* () {
            yield* picks.picked.forget();
            (yield* OpenProduct())('p1');
          },
        },
        'Add',
      );
    });
    expectTypeOf<NeedsOf<typeof _Page>>().toEqualTypeOf<'OpenProduct'>();
  });

  it('keeps the service read after a method written as a generator', () => {
    const _Page = craftComponent('GeneratorMethod', function* () {
      const picks = yield* Picks();
      return button(
        {
          type: 'button',
          click: function* () {
            yield* picks.picked.reset();
            (yield* OpenProduct())('p1');
          },
        },
        'Add',
      );
    });
    expectTypeOf<NeedsOf<typeof _Page>>().toEqualTypeOf<'OpenProduct'>();
  });

  it('asks for nothing more when it reads no other service', () => {
    const _Page = craftComponent('MethodAlone', function* () {
      const picks = yield* Picks();
      return button(
        {
          type: 'button',
          click: function* () {
            yield* picks.picked.forget();
          },
        },
        'Forget',
      );
    });
    expectTypeOf<NeedsOf<typeof _Page>>().toEqualTypeOf<never>();
  });
});
