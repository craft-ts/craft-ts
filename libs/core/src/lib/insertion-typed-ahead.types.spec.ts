import { describe, it } from 'vitest';
import { craftMethod } from './craft-method';
import type { InsertionStateFactoryContext } from './query.core';
import { state } from './state';

type User = Readonly<{ id: string; tags: readonly string[] }>;
declare const initial: User | undefined;

function writer<Value>() {
  return function* ({
    set,
  }: InsertionStateFactoryContext<Value, Record<never, never>>) {
    yield* craftMethod('replace', set);
  };
}

describe('an insertion typed before the state that receives it', () => {
  it('is accepted for an optional value', () => {
    // Types only: never run.
    void function* () {
      yield* state('user', initial, writer<User | undefined>());
      yield* state('name', '', writer<string>());
      // @ts-expect-error the insertion writes another type
      yield* state('count', 0, writer<string>());
    };
  });
});
