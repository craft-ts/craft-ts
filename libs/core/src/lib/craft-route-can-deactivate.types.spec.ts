import { describe, expectTypeOf, it } from 'vitest';
import { craftException } from './craft-exception';
import { craftExceptionHandler } from './craft-route-exceptions';
import { craftRoute } from './craft-routes';

const leave = () => true;

function* enter() {
  return true;
}

function* refuse() {
  return craftException({ _tag: 'REFUSED' });
}

// Never called: this file only holds compile-time expectations.
function _refused(
  sometimes:
    | { canDeactivate: typeof leave; stayMs: number }
    | { stayMs: number },
) {
  // @ts-expect-error `canDeactivate` is never called: see `router.block`.
  craftRoute('a', { stayMs: 0, canDeactivate: leave });

  craftRoute('b', {
    canActivate: enter,
    // @ts-expect-error same refusal next to a generator guard.
    canDeactivate: leave,
  });

  craftRoute(
    'c',
    {
      canActivate: refuse,
      // @ts-expect-error same refusal with exception handlers.
      canDeactivate: leave,
    },
    {
      REFUSED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/');
      }),
    },
  );

  // @ts-expect-error one member of the union declares it.
  craftRoute('d', sometimes);
}

function _accepted(optional: { canDeactivate?: undefined; stayMs: number }) {
  craftRoute('a', optional);
  craftRoute('b', { canActivate: enter, canDeactivate: undefined });
  craftRoute('c', optional, {});

  const redirect = craftRoute('d', { redirectTo: 'home' });
  expectTypeOf(redirect.redirectTo).toEqualTypeOf<'home'>();

  craftRoute(
    'e',
    { canActivate: refuse },
    // @ts-expect-error the exception union is still inferred: REFUSED is missing.
    {},
  );
}

describe('craftRoute: canDeactivate', () => {
  it('is checked at compile time', () => {
    expectTypeOf(_refused).toBeFunction();
    expectTypeOf(_accepted).toBeFunction();
  });
});
