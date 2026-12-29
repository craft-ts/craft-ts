import {
  CraftActivatedRoute,
  craftAwait,
  craftComputed,
  craftException,
  craftExceptionHandler,
  craftExpose,
  craftRoute,
  craftRoutes,
  craftService,
  provideCraftRouter,
  query,
  settled,
  type CraftCompiledRoute,
} from '@craft-ts/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  asyncStateNode,
  craftComponent,
  CraftRouterOutlet,
  div,
  p,
  pendingNode,
  provideCraftRootComponent,
  renderCraft,
  type RenderCraftResult,
} from '../index';
import { slotted } from './async-slot.fixture';
import { uncheckedAppConfig } from '../../testing/unchecked-app-config';

type Visitor = 'ana' | 'bob';

/** Named waits: the code under test stops at one, the test releases it. */
function createGates() {
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => (resolve = done));
    return { promise, resolve };
  };
  const gates = new Map<
    string,
    Record<'reached' | 'released', ReturnType<typeof deferred>>
  >();
  const gate = (name: string) => {
    let found = gates.get(name);
    if (!found) {
      found = { reached: deferred(), released: deferred() };
      gates.set(name, found);
    }
    return found;
  };
  return {
    stopAt: (name: string) => {
      gate(name).reached.resolve();
      return gate(name).released.promise;
    },
    reached: (name: string) => gate(name).reached.promise,
    release: (name: string) => gate(name).released.resolve(),
  };
}

// Component names are unique in a process, so the pages are declared once and
// read the gates of the test under way.
let gates = createGates();

/** Stops a guard at a gate; a gate is never rejected. */
const waitAt = (name: string) =>
  craftAwait(gates.stopAt(name)) as unknown as Generator<never, void, unknown>;

/**
 * `label` and the visitor it reads, then a query that keeps the request open
 * and puts the same visitor in the transfer snapshot.
 */
function* visitorPage(label: string, visitor: () => string) {
  const orders = yield* query('orders', {
    params: visitor,
    loader: async ({ params }) => {
      await gates.stopAt(`page:${params}`);
      return `orders of ${params}`;
    },
  });
  const loaded = yield* craftComputed('loaded', function* () {
    return yield* settled(orders);
  });
  return div([
    slotted(
      asyncStateNode(orders, {
        loading: () => p('loading'),
        reloading: () => p('loading'),
      }),
    ),
    p(() => `${label} ${visitor()}`),
    div([
      p(function* () {
        return String(yield* loaded());
      }),
    ]).pipe(pendingNode({ ssr: 'block' })),
  ]);
}

const App = craftComponent('SsrRouteIsolationApp', () =>
  div([CraftRouterOutlet()]),
);

const { guardIsoRoutes, GuardIsoAccountGuardedData } = craftRoutes('guardIso', [
  craftRoute('account', {
    loadComponent: async (): Promise<never> => Account as never,
    canActivate: function* (route) {
      const visitor = String(route.queryParams['visitor']);
      yield* waitAt(`guard:${visitor}`);
      return { visitor };
    },
  }),
]);
const Account = craftComponent('GuardIsoAccount', function* () {
  const user = yield* GuardIsoAccountGuardedData();
  return yield* visitorPage('account of', () => user().visitor);
});

const { refusalIsoRoutes, injectRefusalIsoAccountVisitorBlockedException } =
  craftRoutes('refusalIso', [
    craftRoute(
      'account',
      {
        component: craftComponent('RefusalIsoAccount', () => p('never')),
        canActivate: function* (route: {
          readonly queryParams: Readonly<Record<string, unknown>>;
        }) {
          const visitor = String(route.queryParams['visitor']);
          yield* waitAt(`guard:${visitor}`);
          return craftException({ _tag: 'VISITOR_BLOCKED' }, { visitor });
        },
      },
      {
        VISITOR_BLOCKED: craftExceptionHandler(function* ({ renderComponent }) {
          return renderComponent({ component: blockedPage() });
        }),
      },
    ),
  ]);
// Declared as a function: the page reads what these routes export.
function blockedPage(): never {
  return Blocked as never;
}
const Blocked = craftComponent('RefusalIsoBlocked', function* () {
  const blocked =
    injectRefusalIsoAccountVisitorBlockedException() as unknown as () => {
      payload: { visitor: string };
    } | null;
  return yield* visitorPage(
    'blocked',
    () => blocked()?.payload.visitor ?? 'nobody',
  );
});

const Profile = craftComponent('ParamIsoProfile', function* () {
  const route = yield* CraftActivatedRoute();
  return yield* visitorPage('profile of', () =>
    String(route.snapshot.params['visitor']),
  );
});
const { paramIsoRoutes } = craftRoutes('paramIso', [
  craftRoute(':visitor', {
    component: Profile,
    canActivate: function* (route) {
      const visitor = String(route.params['visitor']);
      yield* waitAt(`guard:${visitor}`);
      return true;
    },
  }),
]);

// A nested route: its guard is started ahead, while the parent still holds.
// Both requests ask for the same URL, so only the session tells them apart.
let sessions = 0;
const { TeamIsoSession } = craftService(
  { name: 'TeamIsoSession', providedIn: 'global' },
  function* () {
    yield* craftExpose('visitor', (['ana', 'bob'] as const)[sessions++]!);
  },
);
const { teamIsoRoutes, TeamIsoAccountGuardedData } = craftRoutes('teamIso', [
  craftRoute('account', {
    loadComponent: async (): Promise<never> => TeamAccount as never,
    canActivate: function* () {
      const { visitor } = yield* TeamIsoSession();
      yield* waitAt(`guard:${visitor}`);
      return { visitor };
    },
  }),
]);
const TeamAccount = craftComponent('TeamIsoAccount', function* () {
  const user = yield* TeamIsoAccountGuardedData();
  return yield* visitorPage('account of', () => user().visitor);
});
const TeamLayout = craftComponent('TeamIsoLayout', () =>
  div([CraftRouterOutlet()]),
);
const { teamIsoParentRoutes } = craftRoutes('teamIsoParent', [
  craftRoute('team', {
    loadComponent: async () => TeamLayout as never,
    holdUntil: function* () {
      const { visitor } = yield* TeamIsoSession();
      yield* waitAt(`team:${visitor}`);
      // A query named here does not start on a server: only the wait counts.
      return [];
    },
    children: teamIsoRoutes.toRoutes(),
  }),
]);

/**
 * The routes are compiled once and the configuration is built once: a server
 * answers every request with the same objects. What the router learns while it
 * answers one request (guard data, guard exceptions, URL params, guards started
 * ahead) must not reach another one that runs at the same time.
 *
 * Every wait is a promise the test releases by name: no delay, no polling.
 */
describe('SSR route isolation', () => {
  beforeEach(() => {
    gates = createGates();
    sessions = 0;
  });

  function expectOnly(
    result: RenderCraftResult,
    visitor: Visitor,
    label: string,
  ): void {
    const other = visitor === 'ana' ? 'bob' : 'ana';
    const snapshot = JSON.stringify(result.snapshot);
    expect(result.rootHtml).toContain(`${label} ${visitor}`);
    expect(result.rootHtml).not.toContain(other);
    expect(snapshot).toContain(`orders of ${visitor}`);
    expect(snapshot).not.toContain(other);
    // The document, transfer script included.
    expect(result.html).not.toContain(other);
  }

  /** Starts the request of ana, then the one of bob, with one configuration. */
  function requestBoth(
    routes: readonly CraftCompiledRoute[],
    urlOf: (visitor: Visitor) => string,
  ) {
    const config = uncheckedAppConfig({
      providers: [provideCraftRootComponent(App), provideCraftRouter(routes)],
    });
    const request = (visitor: Visitor) =>
      renderCraft({
        config,
        url: urlOf(visitor),
        // Everything the page loaded is sent: the snapshot is checked too.
        securityPolicy: { transfer: { mode: 'legacy' } },
      });
    return Promise.all([request('ana'), request('bob')]);
  }

  /** Both requests are open together; `first` goes through its guard first. */
  async function interleave(
    routes: readonly CraftCompiledRoute[],
    first: Visitor,
    second: Visitor,
    urlOf: (visitor: Visitor) => string,
  ): Promise<Record<Visitor, RenderCraftResult>> {
    const both = requestBoth(routes, urlOf);
    await Promise.all([gates.reached('guard:ana'), gates.reached('guard:bob')]);
    gates.release(`guard:${first}`);
    await gates.reached(`page:${first}`);
    gates.release(`guard:${second}`);
    await gates.reached(`page:${second}`);
    gates.release('page:ana');
    gates.release('page:bob');
    const [ana, bob] = await both;
    return { ana, bob };
  }

  describe.each([
    ['ana', 'bob'],
    ['bob', 'ana'],
  ] as const)('the guard of %s ends before the one of %s', (first, second) => {
    it('keeps the guard data of each request', async () => {
      const results = await interleave(
        guardIsoRoutes.toRoutes(),
        first,
        second,
        (visitor) => `/account?visitor=${visitor}`,
      );
      expectOnly(results.ana, 'ana', 'account of');
      expectOnly(results.bob, 'bob', 'account of');
    });

    it('keeps the guard exceptions of each request', async () => {
      const results = await interleave(
        refusalIsoRoutes.toRoutes(),
        first,
        second,
        (visitor) => `/account?visitor=${visitor}`,
      );
      expectOnly(results.ana, 'ana', 'blocked');
      expectOnly(results.bob, 'bob', 'blocked');
    });

    it('keeps the activated route of each request', async () => {
      const results = await interleave(
        paramIsoRoutes.toRoutes(),
        first,
        second,
        (visitor) => `/${visitor}`,
      );
      expectOnly(results.ana, 'ana', 'profile of');
      expectOnly(results.bob, 'bob', 'profile of');
    });

    it('keeps the guards each request started ahead', async () => {
      const both = requestBoth(
        teamIsoParentRoutes.toRoutes(),
        () => '/team/account',
      );
      await Promise.all(
        ['guard:ana', 'guard:bob', 'team:ana', 'team:bob'].map(gates.reached),
      );
      gates.release('guard:ana');
      gates.release('guard:bob');
      // The parent of `first` is displayed first: its outlet takes the guard
      // prepared for the child.
      gates.release(`team:${first}`);
      await gates.reached(`page:${first}`);
      gates.release(`team:${second}`);
      await gates.reached(`page:${second}`);
      gates.release('page:ana');
      gates.release('page:bob');
      const [ana, bob] = await both;
      expectOnly(ana, 'ana', 'account of');
      expectOnly(bob, 'bob', 'account of');
    });
  });
});
