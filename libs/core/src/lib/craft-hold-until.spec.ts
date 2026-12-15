import { describe, expect, expectTypeOf, it } from 'vitest';
import { craftException, type AnyCraftException } from './craft-exception';
import {
  assertExhaustiveRouteExceptions,
  craftExceptionHandler,
  type RouteExceptionUnion,
} from './craft-route-exceptions';
import { CRAFT_ROUTE_META, type CraftRouteMeta } from './craft-route-meta';
import {
  craftRoute,
  craftRoutes,
  type ResolveCraftRouteComponentDeps,
} from './craft-routes';
import { craftService } from './craft-service';
import { query } from './query';

class Stub {}

// A query whose loader judges its own result: an empty report is an exception
// of the *query*, so every consumer of it sees the same union.
const { Report } = craftService(
  { name: 'Report', providedIn: 'global' },
  function* () {
    yield* query('report', {
      params: () => true,
      loader: async () =>
        Math.random() > 2
          ? craftException({ _tag: 'REPORT_EMPTY' })
          : { totalUsers: 12 },
    });
  },
);

const { Audit } = craftService(
  { name: 'Audit', providedIn: 'global' },
  function* () {
    yield* query('audit', {
      params: () => true,
      loader: async () =>
        Math.random() > 2
          ? craftException({ _tag: 'AUDIT_LOCKED' })
          : { entries: 3 },
    });
  },
);

const { Plain } = craftService(
  { name: 'Plain', providedIn: 'global' },
  function* () {
    yield* query('plain', {
      params: () => true,
      loader: async () => ({ ok: true }),
    });
  },
);

type CodesOf<Exception> = Exception extends { _tag: infer Code } ? Code : never;

describe('holdUntil — typage', () => {
  it('(a) the exceptions of the named query feed the union of handleExceptions', () => {
    const def = craftRoute(
      'report',
      {
        component: Stub,
        holdUntil: function* () {
          return (yield* Report()).report;
        },
      },
      {
        REPORT_EMPTY: craftExceptionHandler(function* ({ redirectUrl }) {
          return redirectUrl('/home');
        }),
      },
    );

    expectTypeOf<
      CodesOf<RouteExceptionUnion<typeof def>>
    >().toEqualTypeOf<'REPORT_EMPTY'>();
    expect(def.path).toBe('report');
  });

  it('(a) a list of queries contributes the union of its members', () => {
    const def = craftRoute(
      'dashboard',
      {
        component: Stub,
        holdUntil: function* () {
          const { report } = yield* Report();
          const { audit } = yield* Audit();
          return [report, audit];
        },
      },
      {
        REPORT_EMPTY: craftExceptionHandler(function* ({ noop }) {
          return noop();
        }),
        AUDIT_LOCKED: craftExceptionHandler(function* ({ stay }) {
          return stay();
        }),
      },
    );

    expectTypeOf<CodesOf<RouteExceptionUnion<typeof def>>>().toEqualTypeOf<
      'REPORT_EMPTY' | 'AUDIT_LOCKED'
    >();
  });

  it('(a) a query without exception adds nothing to the union', () => {
    const def = craftRoute('plain', {
      component: Stub,
      holdUntil: function* () {
        return (yield* Plain()).plain;
      },
    });

    expectTypeOf<RouteExceptionUnion<typeof def>>().toEqualTypeOf<never>();
  });

  it('(b) a missing handler is a compile error', () => {
    craftRoute(
      'report',
      {
        component: Stub,
        holdUntil: function* () {
          return (yield* Report()).report;
        },
      },
      // @ts-expect-error 'REPORT_EMPTY' (from the query behind holdUntil) is unhandled
      {},
    );

    craftRoute(
      'dashboard',
      {
        component: Stub,
        holdUntil: function* () {
          const { report } = yield* Report();
          const { audit } = yield* Audit();
          return [report, audit];
        },
      },
      // @ts-expect-error 'AUDIT_LOCKED' (second query of the list) is unhandled
      {
        REPORT_EMPTY: craftExceptionHandler(function* ({ noop }) {
          return noop();
        }),
      },
    );
  });

  it('(b) the 2-arg form is caught by the collection exhaustiveness check', () => {
    const { demoRoutes } = craftRoutes('demo', [
      craftRoute('report', {
        component: Stub,
        holdUntil: function* () {
          return (yield* Report()).report;
        },
      }).withProviders(() => []),
    ]);
    // @ts-expect-error 'REPORT_EMPTY' is reachable but no handlers were passed
    assertExhaustiveRouteExceptions(demoRoutes);
  });

  it('(b) an extra handler is rejected by the collection exhaustiveness check', () => {
    const { demoRoutes } = craftRoutes('demo', [
      craftRoute(
        'report',
        {
          component: Stub,
          holdUntil: function* () {
            return (yield* Report()).report;
          },
        },
        {
          REPORT_EMPTY: craftExceptionHandler(function* ({ noop }) {
            return noop();
          }),
          NOPE: craftExceptionHandler(function* ({ noop }) {
            return noop();
          }),
        },
      ),
    ]);
    // @ts-expect-error 'NOPE' is not a reachable code
    assertExhaustiveRouteExceptions(demoRoutes);
  });

  it('(c) anything but a query is refused, with a message that says what to write', () => {
    craftRoute('plain', {
      component: Stub,
      // @ts-expect-error holdUntil returns a query, not a plain value
      holdUntil: function* () {
        return { totalUsers: 12 };
      },
    });

    craftRoute('plain', {
      component: Stub,
      // @ts-expect-error holdUntil returns a query, not a promise
      holdUntil: function* () {
        return Promise.resolve(true);
      },
    });

    craftRoute('plain', {
      component: Stub,
      // @ts-expect-error holdUntil does not await: the query is named, not settled
      holdUntil: function* () {
        yield* Plain();
        return undefined;
      },
    });

    craftRoute(
      'report',
      // @ts-expect-error holdUntil returns a query, not a program
      {
        component: Stub,
        holdUntil: function* () {
          return craftException({ _tag: 'REPORT_EMPTY' });
        },
      },
      {},
    );
  });

  it('keeps the route DI tracking: the services the generator yields are route dependencies', () => {
    const def = craftRoute('plain', {
      component: Stub,
      holdUntil: function* () {
        return (yield* Plain()).plain;
      },
    });

    type Deps =
      ResolveCraftRouteComponentDeps<typeof def> extends {
        deps: infer Dependencies;
      }
        ? keyof Dependencies
        : never;
    expectTypeOf<Deps>().toEqualTypeOf<'Plain'>();
  });

  it('keeps the route definition inferred when written inline (no F-19 collapse)', () => {
    const route = craftRoute('slow', {
      loadComponent: () => Promise.resolve({ default: Stub }),
      pendingComponent: { component: Stub },
      stayMs: 10,
      holdUntil: function* () {
        return (yield* Plain()).plain;
      },
    });
    expectTypeOf(route).toHaveProperty('pendingComponent');
    expectTypeOf(route).toHaveProperty('stayMs').toEqualTypeOf<10>();
  });

  it('refuses the removed `resolve` field', () => {
    craftRoute('slow', {
      // @ts-expect-error `resolve` is gone: name the query with `holdUntil`
      component: Stub,
      resolve: function* () {
        return 1;
      },
    });
  });
});

describe('holdUntil — compilation', () => {
  it('compiles into a step of the route chain, not into a data sink', () => {
    const { demoRoutes } = craftRoutes('demo', [
      craftRoute(
        'report',
        {
          component: Stub,
          holdUntil: function* () {
            return (yield* Report()).report;
          },
        },
        {
          REPORT_EMPTY: craftExceptionHandler(function* ({ noop }) {
            return noop();
          }),
        },
      ),
    ]);
    const [compiled] = demoRoutes.toRoutes();
    const meta = (
      compiled.data as Record<string | symbol, CraftRouteMeta> | undefined
    )?.[CRAFT_ROUTE_META];

    expect(typeof meta?.holdUntil).toBe('function');
    expectTypeOf<AnyCraftException>().not.toBeNever();
  });
});
