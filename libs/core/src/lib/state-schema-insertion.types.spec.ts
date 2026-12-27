import { describe, expectTypeOf, it } from 'vitest';
import { craftComputed } from './craft-computed';
import { craftMethod } from './craft-method';
import { craftUse } from './craft-use';
import type { StandardSchemaV1 } from './standard-schema';
import { state } from './state';

declare const label: StandardSchemaV1<number, string>;

// Type-only: nothing here runs.
const withInsertion = () => {
  const value = craftUse(
    state(
      'value',
      { $self: 1, schema: label },
      function* ({ state: current, set, update, patch }) {
        expectTypeOf(craftUse(current())).toEqualTypeOf<string>();
        expectTypeOf<Parameters<typeof set>>().toEqualTypeOf<[string]>();
        expectTypeOf<Parameters<typeof update>>().toEqualTypeOf<
          [(currentState: string) => string]
        >();
        expectTypeOf<Parameters<typeof patch>>().toEqualTypeOf<
          [(currentState: string) => Partial<string>]
        >();
        yield* craftMethod('clear', () => set(''));
        yield* craftComputed('length', function* () {
          return (yield* current()).length;
        });
      },
    ),
  );

  expectTypeOf(craftUse(value())).toEqualTypeOf<string>();
  expectTypeOf(craftUse(value.hasSchema())).toEqualTypeOf<true>();
  expectTypeOf(craftUse(value.hasException())).toEqualTypeOf<boolean>();
  expectTypeOf(craftUse(value.exceptions()).parse).toHaveProperty('state');
  expectTypeOf(craftUse(value.length())).toEqualTypeOf<number>();
  expectTypeOf(value).toHaveProperty('clear');
};

const twoInsertions = () => {
  const none = function* () {
    // Nothing to expose.
  };
  const two = state(
    'two',
    { $self: 1, schema: label },
    function* ({ set }) {
      yield* craftMethod('clear', () => set(''));
    },
    none,
  );
  expectTypeOf(
    two,
  ).toEqualTypeOf<'ERROR: state(name, value, a, b) — compose the insertions with insertStatePipe(a, b)'>();
};

describe('state with a schema and an insertion', () => {
  it('keeps the schema members and the output type', () => {
    expectTypeOf(withInsertion).toBeFunction();
    expectTypeOf(twoInsertions).toBeFunction();
  });
});
