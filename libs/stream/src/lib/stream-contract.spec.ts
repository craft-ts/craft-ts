// The contract readers of the core, asked about a stream: what it emits, what
// it can terminate with, what its handlers need.
import {
  craftException,
  craftGen,
  craftService,
  state,
  type ContractOf,
} from '@craft-ts/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { catchTag, fail, map, of } from '../index';

const { Session } = craftService(
  { name: 'Session', providedIn: 'toProvide' },
  function* () {
    yield* state('token', '');
  },
);
const loadUser = craftGen(function* (id: number) {
  const session = yield* Session();
  if (!session.token()) return craftException({ _tag: 'NOT_AUTHENTICATED' });
  return { id };
});

describe('contract readers on streams', () => {
  it('reads a source that needs nothing and cannot fail', () => {
    const ids = of(1, 2, 3);

    expectTypeOf<ContractOf<typeof ids>>().toEqualTypeOf<{
      readonly success: number;
      readonly exceptions: never;
      readonly requirements: never;
      readonly pendingSources: never;
    }>();

    expect(typeof ids.subscribe).toBe('function');
  });

  it('reads what a generator handler adds to the stream', () => {
    const users = of(1, 2, 3).pipe(
      map(function* (id) {
        return yield* loadUser(id);
      }),
    );

    expectTypeOf<ContractOf<typeof users>>().toEqualTypeOf<{
      readonly success: { id: number };
      readonly exceptions: 'NOT_AUTHENTICATED';
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();

    const usersOrNull = users.pipe(catchTag('NOT_AUTHENTICATED', () => null));

    expectTypeOf<ContractOf<typeof usersOrNull>>().toEqualTypeOf<{
      readonly success: { id: number } | null;
      readonly exceptions: never;
      readonly requirements: 'Session';
      readonly pendingSources: never;
    }>();

    expect(typeof usersOrNull.subscribe).toBe('function');
  });

  it('keeps an exception a stream emits as a value apart from one it fails with', () => {
    // `of` calls `next`: the exception is an item, the stream does not fail.
    const emitted = of(craftException({ _tag: 'AS_A_VALUE' }));

    expectTypeOf<
      ContractOf<typeof emitted>['exceptions']
    >().toEqualTypeOf<never>();
    expectTypeOf<
      ContractOf<typeof emitted>['success']['_tag']
    >().toEqualTypeOf<'AS_A_VALUE'>();

    expect(typeof emitted.subscribe).toBe('function');
  });

  it('reads a stream that only fails', () => {
    const failing = fail(craftException({ _tag: 'BOOM' }));

    expectTypeOf<ContractOf<typeof failing>>().toEqualTypeOf<{
      readonly success: never;
      readonly exceptions: 'BOOM';
      readonly requirements: never;
      readonly pendingSources: never;
    }>();

    expect(typeof failing.subscribe).toBe('function');
  });
});
