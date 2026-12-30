import { describe, expectTypeOf, it } from 'vitest';
import { craftAwait } from './craft-await';
import { craftException, type AnyCraftException } from './craft-exception';
import { craftGen, type ExtractCraftGenExceptions } from './craft-gen';
import { craftLazy } from './craft-lazy';
import { catchTag, retry } from './craft-program-operators';

const load = craftGen(function* (kind: 'missing' | 'denied' | 'ok') {
  if (kind === 'missing') return craftException({ _tag: 'MISSING' });
  if (kind === 'denied') return craftException({ _tag: 'DENIED' });
  return kind;
});

const safe = craftGen(function* () {
  return 'value';
});

function* recover() {
  return 'recovered';
}

describe('catchTag handler', () => {
  it('receives the `_tag`, not a `code`', () => {
    load('ok').pipe(
      catchTag('MISSING', function* (exception) {
        expectTypeOf(exception._tag).toEqualTypeOf<'MISSING'>();
        expectTypeOf(exception.payload).toEqualTypeOf<unknown>();
        // @ts-expect-error an exception has no `code`
        exception.code;
        return 'recovered';
      }),
    );
  });

  it('can still be typed as any craft exception', () => {
    load('ok').pipe(
      catchTag('MISSING', function* (exception: AnyCraftException) {
        return exception._tag;
      }),
    );
  });

  it('types the payload of the exceptions the core raises', () => {
    craftAwait(Promise.resolve(1)).pipe(
      catchTag('CRAFT_PROMISE_REJECTED', function* (exception) {
        expectTypeOf(exception.payload).toEqualTypeOf<{
          readonly cause: unknown;
        }>();
        expectTypeOf(
          exception.CRAFT_PROMISE_REJECTED.cause,
        ).toEqualTypeOf<unknown>();
        return 0;
      }),
    );
    craftLazy(async () => 1).pipe(
      catchTag('CRAFT_LAZY_LOAD_ERROR', function* (exception) {
        expectTypeOf(exception.payload.cause).toEqualTypeOf<unknown>();
        return 0;
      }),
    );
  });
});

describe('a tag the program cannot raise', () => {
  it('is refused by catchTag', () => {
    // @ts-expect-error misspelled tag
    load('ok').pipe(catchTag('MISSNG', recover));
    // @ts-expect-error the program raises nothing
    safe().pipe(catchTag('MISSING', recover));
    load('ok').pipe(
      catchTag('MISSING', recover),
      // @ts-expect-error already caught by the previous stage
      catchTag('MISSING', recover),
    );
  });

  it('is refused by retry', () => {
    // @ts-expect-error misspelled tag
    load('ok').pipe(retry({ times: 1, while: ['MISSNG'] }));
    // @ts-expect-error one of the two tags cannot be raised
    load('ok').pipe(retry({ times: 1, while: ['MISSING', 'OTHER'] }));
    // @ts-expect-error the program raises nothing
    safe().pipe(retry({ times: 1, while: ['MISSING'] }));
    load('ok').pipe(
      catchTag('MISSING', recover),
      // @ts-expect-error already caught by the previous stage
      retry({ times: 1, while: ['MISSING'] }),
    );
  });

  it('keeps reachable tags and the exception union', () => {
    const piped = load('ok').pipe(
      retry({ times: 1, while: ['MISSING', 'DENIED'] }),
      catchTag('MISSING', recover),
      retry({ times: 1 }),
      catchTag('DENIED', recover),
    );
    expectTypeOf<
      ExtractCraftGenExceptions<
        typeof piped extends Generator<infer Yielded, unknown, unknown>
          ? Yielded
          : never
      >
    >().toEqualTypeOf<never>();
    // @ts-expect-error nothing is left to catch
    piped.pipe(catchTag('DENIED', recover));
  });

  it('accepts tags only known as `string`', () => {
    const tags: string[] = ['MISSING'];
    const tag: string = 'MISSING';
    load('ok').pipe(retry({ times: 1, while: tags }));
    load('ok').pipe(catchTag(tag, recover));
  });

  it('accepts a program whose exceptions are not known', () => {
    const untyped = (
      asAny: Generator<any, string, unknown>,
      asUnknown: Generator<unknown, string, unknown>,
      any: any,
    ) => {
      catchTag('ANY', recover)(asAny);
      catchTag('ANY', recover)(asUnknown);
      catchTag('ANY', recover)(any);
      retry({ times: 1, while: ['ANY'] })(asAny);
      retry({ times: 1, while: ['ANY'] })(asUnknown);
      retry({ times: 1, while: ['ANY'] })(any);
    };
    expectTypeOf(untyped).toBeFunction();
    const loose = craftGen(function* (exception: AnyCraftException) {
      return exception;
    });
    loose(craftException({ _tag: 'X' })).pipe(catchTag('ANY', recover));
  });
});
