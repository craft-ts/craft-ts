import { craftException } from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import {
  fail,
  of,
  retry,
  tap,
  type CraftStream,
  type StreamExceptions,
  type StreamYielded,
} from '../index';

const missing = () => craftException({ _tag: 'Missing' as const });

describe('retry.while', () => {
  it('refuses a tag the stream cannot raise', () => {
    // @ts-expect-error misspelled tag
    fail(missing()).pipe(retry({ times: 1, while: ['Misssing'] }));
    // @ts-expect-error the stream raises nothing
    of(1).pipe(retry({ times: 1, while: ['Missing'] }));
    fail(missing()).pipe(
      tap(() => undefined),
      // @ts-expect-error still refused after another operator
      retry({ times: 1, while: ['Missing', 'Other'] }),
    );
  });

  it('keeps reachable tags, plain counts and the value type', () => {
    const retried = fail(missing()).pipe(
      retry({ times: 1, while: ['Missing'] }),
    );
    expectTypeOf<
      StreamExceptions<StreamYielded<typeof retried>>['_tag']
    >().toEqualTypeOf<'Missing'>();
    const counted = of(1).pipe(retry(2));
    expectTypeOf(counted).toExtend<CraftStream<number, unknown>>();
    const unfiltered = of(1).pipe(retry({ times: 2 }));
    expectTypeOf(unfiltered).toExtend<CraftStream<number, unknown>>();
  });

  it('accepts a stream whose exceptions are not known', () => {
    const untyped = (
      asAny: CraftStream<number, any>,
      asUnknown: CraftStream<number, unknown>,
    ) => {
      asAny.pipe(retry({ times: 1, while: ['Anything'] }));
      asUnknown.pipe(retry({ times: 1, while: ['Anything'] }));
    };
    expectTypeOf(untyped).toBeFunction();
  });
});
