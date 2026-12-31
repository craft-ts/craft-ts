import {
  craftAppConfig,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  query,
  state,
  withProviders,
  type CraftAppMissing,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import {
  bootstrapCraft,
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  provideCraftRootComponent,
} from '../index';

declare const anything: any;

// A dependency typed `any` hides what a service reads. Type-only: what was
// refused around it must stay refused.
const App = craftComponent('App', () => div([CraftRouterOutlet()]));

const { RealAnyParams } = craftService(
  { name: 'RealAnyParams', providedIn: 'toProvide' },
  function* () {
    yield* query('found', {
      params: function* () {
        return yield* anything;
      },
      loader: function* () {
        return 1;
      },
    });
  },
);

const RealAnyPage = craftComponent('RealAnyPage', function* () {
  yield* RealAnyParams();
  return p('x');
});

const { realAnyRoutes } = craftRoutes('realAny', [
  craftRoute('one', { component: RealAnyPage }, {}),
]);

const unprovided = craftAppConfig().pipe(
  withProviders(() => [
    provideCraftRootComponent(App),
    provideCraftRouter(realAnyRoutes.toRoutes()),
  ]),
);

describe('a dependency really typed any', () => {
  it('keeps the missing provider refused at bootstrap', () => {
    expectTypeOf<CraftAppMissing<typeof unprovided>>().not.toBeNever();
    const start = () =>
      // @ts-expect-error nothing provides RealAnyParams
      bootstrapCraft({ config: unprovided });
    expectTypeOf(start).toBeFunction();
  });

  it('keeps a global service that reads it refused at its declaration', () => {
    const declare = () =>
      craftService(
        { name: 'RealAnyGlobal', providedIn: 'global' },
        // @ts-expect-error a global service cannot depend on an unknown one
        function* () {
          yield* state('value', 1);
          yield* anything;
        },
      );
    expectTypeOf(declare).toBeFunction();
  });

  it('keeps a factory that is itself any refused where it is read', () => {
    const declare = () => {
      const { RealAnyFactory } = craftService(
        { name: 'RealAnyFactory', providedIn: 'toProvide' },
        anything,
      );
      return function* () {
        // @ts-expect-error the service of an `any` factory cannot be called
        yield* RealAnyFactory();
      };
    };
    expectTypeOf(declare).toBeFunction();
  });
});
