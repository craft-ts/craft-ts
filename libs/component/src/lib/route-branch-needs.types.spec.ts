import {
  assertExhaustiveRouteExceptions,
  craftAppConfig,
  craftException,
  craftExceptionHandler,
  craftGen,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
  withProviders,
  type CraftAppMissing,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { div, main } from './hyperscript';

const { Gate } = craftService(
  { name: 'Gate', providedIn: 'toProvide' },
  function* () {
    yield* state('isOpen', false);
  },
);

const Page = craftComponent('RbnPage', () => main('Page'));
const page = loadCraftComponent(async () => Page);
const App = craftComponent('RbnApp', () => div([CraftRouterOutlet()]));
function app<const Routes extends readonly CraftCompiledRoute[]>(
  routes: Routes,
) {
  return craftAppConfig().pipe(
    withProviders(() => [
      provideCraftRootComponent(App),
      provideCraftRouter(routes),
    ]),
  );
}
const sometimes = () => Math.random() > 2;

describe('a service read on one side of a condition only', () => {
  it('is counted in a guard', () => {
    function* open() {
      return (yield* Gate.isOpen()) === true;
    }
    const { rbnGuardRoutes } = craftRoutes('rbnGuard', [
      craftRoute('rbn-guard', {
        ...page,
        canActivate: () => (sometimes() ? open() : true),
      }),
    ]);
    const config = app(rbnGuardRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toExtend<string>();
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
  });

  it('is counted in canMatch', () => {
    function* open() {
      return (yield* Gate.isOpen()) === true;
    }
    const { rbnMatchRoutes } = craftRoutes('rbnMatch', [
      craftRoute('rbn-match', {
        ...page,
        canMatch: () => (sometimes() ? open() : true),
      }),
    ]);
    const config = app(rbnMatchRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toExtend<string>();
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
  });

  it('is counted in redirectTo', () => {
    function* target() {
      return (yield* Gate.isOpen()) ? '/rbn-a' : '/rbn-b';
    }
    const { rbnRedirectRoutes } = craftRoutes('rbnRedirect', [
      craftRoute('rbn-redirect', {
        redirectTo: () => (sometimes() ? target() : '/rbn-a'),
      }),
    ]);
    const config = app(rbnRedirectRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toExtend<string>();
    expectTypeOf<CraftAppMissing<typeof config>>().not.toBeNever();
  });
});

describe('an exception a guard returns', () => {
  const closed = () => craftException({ _tag: 'Closed' });
  const enter = craftGen(function* () {
    return sometimes() ? craftException({ _tag: 'Refused' }) : true;
  });

  it('asks for its handler', () => {
    const { rbnReturnedRoutes } = craftRoutes('rbnReturned', [
      craftRoute('rbn-returned', {
        ...page,
        canActivate: function* () {
          return sometimes() ? true : closed();
        },
      }),
    ]);
    // @ts-expect-error 'Closed' has no handler
    assertExhaustiveRouteExceptions(rbnReturnedRoutes);
  });

  it('asks for its handler without a generator, or behind a promise', () => {
    const { rbnPlainRoutes } = craftRoutes('rbnPlain', [
      craftRoute('rbn-plain', {
        ...page,
        canActivate: () => (sometimes() ? true : closed()),
      }),
    ]);
    // @ts-expect-error 'Closed' has no handler
    assertExhaustiveRouteExceptions(rbnPlainRoutes);

    const { rbnPromiseRoutes } = craftRoutes('rbnPromise', [
      craftRoute('rbn-promise', {
        ...page,
        canActivate: async () => (sometimes() ? true : closed()),
      }),
    ]);
    // @ts-expect-error 'Closed' has no handler
    assertExhaustiveRouteExceptions(rbnPromiseRoutes);
  });

  it('asks for its handler when one side of a condition raises it', () => {
    function* check() {
      return (yield* enter()) === true;
    }
    const { rbnSideRoutes } = craftRoutes('rbnSide', [
      craftRoute('rbn-side', {
        ...page,
        canActivate: () => (sometimes() ? check() : true),
      }),
    ]);
    // @ts-expect-error 'Refused' has no handler
    assertExhaustiveRouteExceptions(rbnSideRoutes);
  });

  it('is handled beside another exception of the route', () => {
    const { rbnHandledRoutes } = craftRoutes('rbnHandled', [
      craftRoute(
        'rbn-handled',
        {
          ...page,
          canMatch: function* () {
            return (yield* enter()) === true;
          },
          canActivate: function* () {
            return sometimes() ? true : closed();
          },
        },
        {
          Closed: craftExceptionHandler(function* ({ stay }) {
            return stay();
          }),
          Refused: craftExceptionHandler(function* ({ stay }) {
            return stay();
          }),
        },
      ),
    ]);
    assertExhaustiveRouteExceptions(rbnHandledRoutes);
  });

  it('asks nothing of a guard that raises none', () => {
    const { rbnQuietRoutes } = craftRoutes('rbnQuiet', [
      craftRoute('rbn-quiet', { ...page, canActivate: () => sometimes() }),
      craftRoute('rbn-any', {
        ...page,
        canActivate: () => JSON.parse('true'),
      }),
    ]);
    assertExhaustiveRouteExceptions(rbnQuietRoutes);
  });
});
