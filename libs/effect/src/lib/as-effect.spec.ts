// `AsEffect` reads a craft program as `Effect<A, E>`. It used to look for the
// exceptions themselves in the generator's `Yielded`, where only their markers
// travel: every program came out as `Effect<A, never>`.
import {
  catchTag,
  craftException,
  craftGen,
  type CraftExceptionResult,
} from '@craft-ts/core';
import { Data, Effect } from 'effect';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  AsEffect,
  CraftProgramExceptions,
  CraftProgramSuccess,
} from './as-effect';
import { runEffect } from './run-effect';

type User = { id: string; name: string };

type CodesOf<Exception> = Exception extends { _tag: infer Code } ? Code : never;

const loadUser = craftGen(function* (id: string) {
  if (!id) return craftException({ _tag: 'NOT_FOUND' }, { id });
  if (id === 'guest') return craftException({ _tag: 'NOT_AUTHENTICATED' });
  return { id, name: 'Ada' } satisfies User;
});

describe('AsEffect', () => {
  it('reads the exceptions a craftGen program advertises', () => {
    expectTypeOf<
      CodesOf<CraftProgramExceptions<typeof loadUser>>
    >().toEqualTypeOf<'NOT_FOUND' | 'NOT_AUTHENTICATED'>();
    expectTypeOf<CraftProgramSuccess<typeof loadUser>>().toEqualTypeOf<User>();
    expectTypeOf<AsEffect<typeof loadUser>>().toEqualTypeOf<
      Effect.Effect<User, CraftProgramExceptions<typeof loadUser>>
    >();
    // The payload travels with its exception, not only the code.
    expectTypeOf<
      Extract<CraftProgramExceptions<typeof loadUser>, { _tag: 'NOT_FOUND' }>
    >().toExtend<CraftExceptionResult<{ _tag: 'NOT_FOUND' }, { id: string }>>();

    expect(typeof loadUser).toBe('function');
  });

  it('reads an invocation the same way as its factory', () => {
    type Invocation = ReturnType<typeof loadUser>;

    expectTypeOf<CodesOf<CraftProgramExceptions<Invocation>>>().toEqualTypeOf<
      'NOT_FOUND' | 'NOT_AUTHENTICATED'
    >();
    expectTypeOf<CraftProgramSuccess<Invocation>>().toEqualTypeOf<User>();
  });

  it('follows the exceptions through composition and catchTag', () => {
    const page = craftGen(function* () {
      const user = yield* loadUser('1').pipe(
        catchTag('NOT_FOUND', function* () {
          return undefined;
        }),
      );
      if (!user) return craftException({ _tag: 'EMPTY_PAGE' });
      return user.name;
    });

    expectTypeOf<CodesOf<CraftProgramExceptions<typeof page>>>().toEqualTypeOf<
      'NOT_AUTHENTICATED' | 'EMPTY_PAGE'
    >();
    expectTypeOf<CraftProgramSuccess<typeof page>>().toEqualTypeOf<string>();

    expect(typeof page).toBe('function');
  });

  it('reads the exceptions a bare generator still returns', () => {
    // Not wrapped by craftGen: nothing has moved the exception out of the
    // return type yet, the host it is handed to does.
    const loader = function* (id: string) {
      if (!id) return craftException({ _tag: 'NOT_FOUND' });
      return { id, name: 'Ada' } satisfies User;
    };

    expectTypeOf<
      CodesOf<CraftProgramExceptions<typeof loader>>
    >().toEqualTypeOf<'NOT_FOUND'>();
    expectTypeOf<CraftProgramSuccess<typeof loader>>().toEqualTypeOf<User>();

    expect(typeof loader).toBe('function');
  });

  it('reads the error channel of an Effect a program runs', () => {
    class UserNotFound extends Data.TaggedError('UserNotFound')<{
      readonly id: string;
    }> {}
    const fetchUser: Effect.Effect<User, UserNotFound> = Effect.fail(
      new UserNotFound({ id: '1' }),
    );
    const program = function* () {
      return yield* runEffect(fetchUser);
    };

    expectTypeOf<
      CodesOf<CraftProgramExceptions<typeof program>>
    >().toEqualTypeOf<'UserNotFound'>();
    expectTypeOf<CraftProgramSuccess<typeof program>>().toEqualTypeOf<User>();

    expect(typeof program).toBe('function');
  });

  it('declares no exception for a program that cannot fail', () => {
    const now = function* () {
      return 42;
    };

    expectTypeOf<AsEffect<typeof now>>().toEqualTypeOf<Effect.Effect<number>>();

    expect(typeof now).toBe('function');
  });
});
