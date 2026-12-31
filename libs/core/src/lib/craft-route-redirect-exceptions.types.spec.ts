import { describe, expectTypeOf, it } from 'vitest';
import { craftException } from './craft-exception';
import { craftGen } from './craft-gen';
import { catchTag } from './craft-program-operators';
import { assertExhaustiveRouteExceptions } from './craft-route-exceptions';
import { craftRoute, craftRoutes } from './craft-routes';
import { craftService } from './craft-service';
import { query } from './query';

const { Profile } = craftService(
  { name: 'Profile', providedIn: 'global' },
  function* () {
    yield* query('user', {
      params: () => '1',
      loader: function* () {
        if (Math.random() > 2) return craftException({ _tag: 'NOT_FOUND' });
        return { name: 'Ada' };
      },
    });
  },
);

const { raisingRoutes } = craftRoutes('raising', [
  craftRoute('go', {
    redirectTo: function* () {
      return (yield* Profile.user.settledValue()).name === 'Ada' ? '/a' : '/b';
    },
  }),
]);

const { caughtRoutes } = craftRoutes('caught', [
  craftRoute('go', {
    redirectTo: function* () {
      return yield* craftGen(function* () {
        return (yield* Profile.user.settledValue()).name === 'Ada'
          ? '/a'
          : '/b';
      })().pipe(
        catchTag('NOT_FOUND', function* () {
          return '/missing';
        }),
      );
    },
  }),
]);

describe('a redirectTo that can raise', () => {
  it('is refused, and accepted once it answers the exception itself', () => {
    const check = () => {
      // @ts-expect-error no handler runs for the NOT_FOUND of a redirect
      assertExhaustiveRouteExceptions(raisingRoutes);
      assertExhaustiveRouteExceptions(caughtRoutes);
    };
    expectTypeOf(check).toBeFunction();
  });
});

describe('a generic helper that asserts its collection', () => {
  it('compiles, and keeps the concrete refusals beside it', () => {
    const _target = <Target extends string>(target: Target) => {
      const { targetRoutes } = craftRoutes('target', [
        craftRoute('go', { redirectTo: () => target }),
      ]);
      assertExhaustiveRouteExceptions(targetRoutes);
    };
    const _guard = <Yielded>(
      check: () => Generator<Yielded, boolean, unknown>,
    ) => {
      const { guardRoutes } = craftRoutes('guard', [
        craftRoute('go', {
          canActivate: function* () {
            return yield* check();
          },
          redirectTo: '/next',
        }),
      ]);
      assertExhaustiveRouteExceptions(guardRoutes);
    };
    const _mixed = <Target extends string>(target: Target) => {
      const { mixedRoutes } = craftRoutes('mixed', [
        craftRoute('generic', { redirectTo: () => target }),
        craftRoute('raising', {
          redirectTo: function* () {
            return (yield* Profile.user.settledValue()).name;
          },
        }),
      ]);
      // @ts-expect-error a concrete refusal stays beside a generic route
      assertExhaustiveRouteExceptions(mixedRoutes);
    };
    expectTypeOf([_target, _guard, _mixed]).toBeArray();
  });
});
