import {
  craftAppConfig,
  craftException,
  craftExceptionHandler,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  state,
  withProviders,
  type CraftAppMissing,
  type CraftCompiledRoute,
  type CraftExceptionResult,
} from '@craft-ts/core';
import { describe, expectTypeOf, it } from 'vitest';
import { loadCraftComponent, provideCraftRootComponent } from './bridge';
import { craftComponent } from './component';
import { CraftRouterOutlet } from './craft-router-outlet';
import { div, main } from './hyperscript';

const Page = craftComponent('RhtPage', () => main('Page'));
const page = loadCraftComponent(async () => Page);
const App = craftComponent('RhtApp', () => div([CraftRouterOutlet()]));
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

type Moved = CraftExceptionResult<{ _tag: 'MOVED' }, unknown>;
type Gone = CraftExceptionResult<{ _tag: 'GONE' }, unknown>;
type Widened<
  Code extends string,
  Path extends string,
> = `The ${Code} exception handler of path: "${Path}" has a type argument, so what it renders is unknown. Fix: remove the type argument of craftExceptionHandler, the exception is inferred`;

const { Gate } = craftService(
  { name: 'Gate', providedIn: 'toProvide' },
  function* () {
    yield* state('isOpen', false);
  },
);
const Reader = craftComponent('RhtReader', function* () {
  yield* Gate.isOpen();
  return main('Reader');
});
const sometimes = () => Math.random() > 2;

// A type argument on craftExceptionHandler leaves the second one to its
// default, which forgets what the handler returns.
describe('an exception handler written with a type argument', () => {
  const { typedRoutes } = craftRoutes('typed', [
    craftRoute(
      'typed',
      {
        ...page,
        canActivate: function* () {
          return craftException({ _tag: 'MOVED' });
        },
      },
      {
        MOVED: craftExceptionHandler<Moved>(function* ({ redirectUrl }) {
          return redirectUrl('/elsewhere');
        }),
      },
    ),
  ]);

  it('is refused with the correction to make', () => {
    const config = app(typedRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      Widened<'MOVED', 'typed'>
    >();
  });

  it('is named for each code, beside what the other screens miss', () => {
    const { bothRoutes } = craftRoutes('both', [
      craftRoute(
        'both',
        {
          ...page,
          pendingComponent: { component: Reader },
          canActivate: function* () {
            return sometimes()
              ? craftException({ _tag: 'MOVED' })
              : craftException({ _tag: 'GONE' });
          },
        },
        {
          MOVED: craftExceptionHandler<Moved>(function* ({ redirectUrl }) {
            return redirectUrl('/elsewhere');
          }),
          GONE: craftExceptionHandler<Gone>(function* ({ renderComponent }) {
            return renderComponent({ component: Page });
          }),
        },
      ),
    ]);
    const config = app(bothRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toEqualTypeOf<
      | Widened<'MOVED', 'both'>
      | Widened<'GONE', 'both'>
      | 'Missing provider for the Gate service in the pending component of path: "both". Fix: withProviders(() => [provideGate()])'
    >();
  });

  // Without the type argument, the handler keeps what it returns.
  it('is accepted once the type argument is removed', () => {
    const { inferredRoutes } = craftRoutes('inferred', [
      craftRoute(
        'inferred',
        {
          ...page,
          canActivate: function* () {
            return craftException({ _tag: 'MOVED' });
          },
        },
        {
          MOVED: craftExceptionHandler(function* ({ redirectUrl }) {
            return redirectUrl('/elsewhere');
          }),
        },
      ),
    ]);
    const config = app(inferredRoutes.toRoutes());
    expectTypeOf<CraftAppMissing<typeof config>>().toBeNever();
  });
});
