import { craftComputed } from '@craft-ts/core';
import type { Equal, Expect } from 'test-type';
import { describe, it } from 'vitest';
import { mediaQuery, preferredColorScheme } from '../index';

// Never called: the assertions are checked by `typecheck-spec`.
function* typeAssertions() {
  const isWide = yield* mediaQuery('isWide', '(min-width: 1024px)', {
    server: false,
  });
  const scheme = yield* preferredColorScheme('scheme', { server: 'light' });
  // The same type as a named computed: the name, the value, and reads that a
  // reader tracks through `yield*`.
  const computedWide = yield* craftComputed('isWide', (): boolean => true);
  const computedScheme = yield* craftComputed(
    'scheme',
    (): 'light' | 'dark' => 'light',
  );
  const label = yield* craftComputed('label', function* () {
    return `${yield* isWide()} ${yield* scheme()}`;
  });
  const computedLabel = yield* craftComputed('label', function* () {
    return `${yield* computedWide()} ${yield* computedScheme()}`;
  });

  const assertions: [
    Expect<Equal<typeof isWide, typeof computedWide>>,
    Expect<Equal<typeof scheme, typeof computedScheme>>,
    Expect<Equal<typeof label, typeof computedLabel>>,
  ] = [true, true, true];

  // @ts-expect-error the server value is required
  mediaQuery('missing', '(min-width: 1024px)');
  // @ts-expect-error the server value is required
  mediaQuery('empty', '(min-width: 1024px)', {});
  // @ts-expect-error the server value is a boolean
  mediaQuery('wrong', '(min-width: 1024px)', { server: 'no' });
  // @ts-expect-error a scheme is 'light' or 'dark'
  preferredColorScheme('scheme', { server: 'sepia' });

  // @ts-expect-error read-only
  isWide.set(true);
  // @ts-expect-error read-only
  isWide.update((value: boolean) => !value);
  // @ts-expect-error read-only
  scheme.set('dark');

  return assertions;
}

describe('mediaQuery types', () => {
  it('requires a server value, is read-only and typed as a named computed', () => {
    void typeAssertions;
  });
});
