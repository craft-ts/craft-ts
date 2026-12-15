import {
  assertExhaustiveRouteExceptions,
  craftException,
  craftExceptionHandler,
  craftGen,
  craftRoutes,
  craftService,
  query,
  craftRoute,
  craftSleep,
  retry,
  craftUntilSettled,
  type CanRun,
  type ComponentDepsOf,
  type RouteCheckedDI,
} from '@craft-ts/core';
import { loadCraftComponent } from '@craft-ts/component';
import { SlowReport } from './slow-report';

// --- Slow guard + slow holdUntil demo (non-blocking outlet) -------------------
// Two deliberately slow async steps (~1.5s each) used to showcase
// `CraftRouterOutlet`: the URL commits immediately, the pending component
// runs the stay→blank→loader phases, and the target is mounted ONLY once BOTH the guard
// and the held report have settled. Both are cached global queries, so the FIRST
// visit is slow (pending UI) and a revisit is instant (warm cache) — use the
// Clear cache button to replay the pending state.
//
// This lives in its own lazy child collection on purpose: it owns the slow
// navigation example and keeps its route-specific DI checks local.
const { SlowAccess } = craftService(
  { name: 'SlowAccess', providedIn: 'global' },
  function* () {
    yield* query('slowAccess', {
      params: () => true,
      loader: function* () {
        yield* craftSleep(1500);
        return { allowed: true };
      },
    });
  },
);

// Slow canActivate: suspends ~1.5s until the access check settles, then either
// allows navigation or short-circuits with a typed NOT_AUTHENTICATED exception
// routed through `handleExceptions`.
const slowAccessGuard = craftGen(function* () {
  const accessRef = (yield* SlowAccess()).slowAccess;
  const access = yield* craftUntilSettled(accessRef);
  return access.allowed
    ? access
    : craftException({ _tag: 'NOT_AUTHENTICATED' });
});

export const { slowPageRoutes } = craftRoutes('slowPage', [
  craftRoute(
    '',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./slow-page')).then(
          ({ default: component }) => component,
        ),
      ),
      // Slow (~1.5s) — the outlet shows the pending component until it settles.
      // `retry` replays the whole guard program on failure (E unchanged, so
      // NOT_AUTHENTICATED still routes through `handleExceptions`).
      canActivate: function* () {
        return yield* slowAccessGuard().pipe(
          retry({ times: 2, backoff: 'linear', delayMs: 250 }),
        );
      },
      // Slow (~1.5s) — the route NAMES the query it waits for; the target mounts
      // only once it is settled, and the page reads that very query
      // (`yield* slowReport.settledValue()`). An empty report is an exception of
      // the query itself (see `slow-report.ts`): it surfaces in `handleExceptions`
      // below, where the compiler makes the route say what the navigation does.
      holdUntil: function* () {
        return (yield* SlowReport()).slowReport;
      },
    },
    {
      // Exhaustive over canActivate ∪ canMatch ∪ holdUntil, enforced at the call site.
      REPORT_EMPTY: craftExceptionHandler(function* ({ renderComponent }) {
        return renderComponent({
          loadComponent: () => import('./empty-report'),
        });
      }),
      NOT_AUTHENTICATED: craftExceptionHandler(function* ({ redirectUrl }) {
        return redirectUrl('/login-form');
      }),
    },
  ),
  // A quiet day: the route holds on a report that is always empty, so the
  // `REPORT_EMPTY` handler renders the empty-report component — the same
  // outcome, every time, for whoever navigates here (see the link on the page).
  craftRoute(
    'quiet',
    {
      ...loadCraftComponent(({ withRetry }) =>
        withRetry(import('./slow-page')).then(
          ({ default: component }) => component,
        ),
      ),
      holdUntil: function* () {
        return (yield* SlowReport()).quietReport;
      },
    },
    {
      REPORT_EMPTY: craftExceptionHandler(function* ({ renderComponent }) {
        return renderComponent({
          loadComponent: () => import('./empty-report'),
        });
      }),
    },
  ),
]);

// Required-handler safety net for routes authored with the 2-arg `craftRoute()` form.
assertExhaustiveRouteExceptions(slowPageRoutes);

// O(1) component DI check for this lazy collection. Keeping the check local
// avoids expanding the already-deep guard/holdUntil dependency graph a second
// time while still validating the component contract inferred from the SFC.
type _CheckSlowPageDI = RouteCheckedDI<
  ComponentDepsOf<(typeof import('./slow-page'))['default']>,
  never,
  never,
  'component: slow-page'
>;
type _CanRunSlowPage = CanRun<_CheckSlowPageDI>;
